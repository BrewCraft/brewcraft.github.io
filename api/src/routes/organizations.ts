import { Router } from "express";
import { z } from "zod";
import crypto from "crypto";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { auditLog } from "../middleware/auditLog.js";
import { validate } from "../middleware/validation.js";
import { apiRateLimiter } from "../middleware/rateLimiter.js";
import { storage } from "../storage/inMemory.js";
import { AppError } from "../middleware/errorHandler.js";
import {
  Organization,
  OrganizationMember,
  OrganizationRole,
  CreateOrganizationRequest,
  UpdateOrganizationRequest,
  InviteMemberRequest,
  UpdateMemberRoleRequest,
  PaginationParams,
} from "../types.js";
import { sortItems, paginateResponse } from "../utils/sort.js";

export const organizationsRouter = Router();

const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  search: z.string().optional(),
});

const createOrgSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().max(1000).optional(),
});

const updateOrgSchema = createOrgSchema.partial();

const inviteMemberSchema = z.object({
  email: z.string().email(),
  role: z.enum(["admin", "member", "viewer"]),
});

const updateMemberRoleSchema = z.object({
  role: z.enum(["admin", "member", "viewer"]),
});

async function getUserRole(req: AuthenticatedRequest, organizationId: string): Promise<OrganizationRole | null> {
  const userId = req.user!.userId;
  const org = await storage.organizations.findById(organizationId);
  if (!org) return null;
  if (org.ownerId === userId) return "owner";
  const member = await storage.organizationMembers.findByUserIdAndOrgId(userId, organizationId);
  return member?.role ?? null;
}

async function requireOrgRole(req: AuthenticatedRequest, organizationId: string, allowedRoles: OrganizationRole[]): Promise<void> {
  const role = await getUserRole(req, organizationId);
  if (!role || !allowedRoles.includes(role)) {
    throw new AppError("FORBIDDEN", "Insufficient permissions", 403);
  }
}

organizationsRouter.post("/", requireAuth, apiRateLimiter, auditLog("create", "organization"), validate(createOrgSchema), async (req: AuthenticatedRequest, res) => {
  const now = new Date().toISOString();
  const organization: Organization = {
    id: crypto.randomUUID(),
    name: req.body.name,
    description: req.body.description,
    ownerId: req.user!.userId,
    createdAt: now,
    updatedAt: now,
  };

  await storage.organizations.create(organization);

  const ownerMember: OrganizationMember = {
    id: crypto.randomUUID(),
    organizationId: organization.id,
    userId: req.user!.userId,
    email: req.user!.email,
    name: "",
    role: "owner",
    status: "active",
    invitedBy: req.user!.userId,
    invitedAt: now,
    acceptedAt: now,
    createdAt: now,
    updatedAt: now,
  };

  const user = await storage.users.findById(req.user!.userId);
  if (user) {
    ownerMember.name = user.name;
  }

  await storage.organizationMembers.create(ownerMember);

  res.status(201).json({ data: organization });
});

organizationsRouter.get("/", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  const { page, limit, sortBy, sortOrder, search } = req.query as unknown as PaginationParams & { search?: string };

  const ownedOrgs = await storage.organizations.findByUserId(req.user!.userId);
  const memberOrgs = await storage.organizations.findByMemberId(req.user!.userId);

  const orgMap = new Map<string, Organization>();
  for (const org of [...ownedOrgs, ...memberOrgs]) {
    orgMap.set(org.id, org);
  }

  let items = Array.from(orgMap.values());

  if (search) {
    const query = (search as string).toLowerCase();
    items = items.filter((o) => o.name.toLowerCase().includes(query) || o.description?.toLowerCase().includes(query));
  }

  items = sortItems(items, sortBy, sortOrder);
  const response = paginateResponse(items, { page, limit, sortBy, sortOrder });
  res.json({ data: response.data, meta: response.pagination });
});

organizationsRouter.get("/:id", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const organization = await storage.organizations.findById(req.params.id);
  if (!organization) {
    throw new AppError("NOT_FOUND", "Organization not found", 404);
  }

  const role = await getUserRole(req, organization.id);
  if (!role) {
    throw new AppError("FORBIDDEN", "Access denied", 403);
  }

  const members = await storage.organizationMembers.findByOrganizationId(organization.id);

  res.json({ data: { ...organization, members } });
});

organizationsRouter.patch("/:id", requireAuth, apiRateLimiter, auditLog("update", "organization"), validate(updateOrgSchema), async (req: AuthenticatedRequest, res) => {
  const organization = await storage.organizations.findById(req.params.id);
  if (!organization) {
    throw new AppError("NOT_FOUND", "Organization not found", 404);
  }

  await requireOrgRole(req, organization.id, ["owner", "admin"]);

  const updated = await storage.organizations.update(req.params.id, {
    ...req.body,
    updatedAt: new Date().toISOString(),
  });

  res.json({ data: updated });
});

organizationsRouter.delete("/:id", requireAuth, apiRateLimiter, auditLog("delete", "organization"), async (req: AuthenticatedRequest, res) => {
  const organization = await storage.organizations.findById(req.params.id);
  if (!organization) {
    throw new AppError("NOT_FOUND", "Organization not found", 404);
  }

  if (organization.ownerId !== req.user!.userId) {
    throw new AppError("FORBIDDEN", "Only the owner can delete the organization", 403);
  }

  await storage.organizations.delete(req.params.id);
  res.status(204).send();
});

organizationsRouter.post("/:id/members", requireAuth, apiRateLimiter, auditLog("create", "organization_member"), validate(inviteMemberSchema), async (req: AuthenticatedRequest, res) => {
  const organization = await storage.organizations.findById(req.params.id);
  if (!organization) {
    throw new AppError("NOT_FOUND", "Organization not found", 404);
  }

  await requireOrgRole(req, organization.id, ["owner", "admin"]);

  const { email, role } = req.body;

  const existingMember = await storage.organizationMembers.findByEmailAndOrgId(email, organization.id);
  if (existingMember) {
    throw new AppError("CONFLICT", "User is already a member or has a pending invitation", 409);
  }

  const invitedUser = await storage.users.findByEmail(email);
  const userId = invitedUser?.id ?? crypto.randomUUID();

  const now = new Date().toISOString();
  const member: OrganizationMember = {
    id: crypto.randomUUID(),
    organizationId: organization.id,
    userId,
    email,
    name: invitedUser?.name ?? "",
    role,
    status: invitedUser ? "active" : "pending",
    invitedBy: req.user!.userId,
    invitedAt: now,
    acceptedAt: invitedUser ? now : undefined,
    createdAt: now,
    updatedAt: now,
  };

  await storage.organizationMembers.create(member);

  res.status(201).json({ data: member });
});

organizationsRouter.get("/:id/members", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const organization = await storage.organizations.findById(req.params.id);
  if (!organization) {
    throw new AppError("NOT_FOUND", "Organization not found", 404);
  }

  await requireOrgRole(req, organization.id, ["owner", "admin", "member", "viewer"]);

  const members = await storage.organizationMembers.findByOrganizationId(organization.id);
  res.json({ data: members });
});

organizationsRouter.patch("/:id/members/:userId", requireAuth, apiRateLimiter, auditLog("update", "organization_member"), validate(updateMemberRoleSchema), async (req: AuthenticatedRequest, res) => {
  const organization = await storage.organizations.findById(req.params.id);
  if (!organization) {
    throw new AppError("NOT_FOUND", "Organization not found", 404);
  }

  await requireOrgRole(req, organization.id, ["owner", "admin"]);

  const targetMember = await storage.organizationMembers.findByUserIdAndOrgId(req.params.userId, organization.id);
  if (!targetMember) {
    throw new AppError("NOT_FOUND", "Member not found", 404);
  }

  if (targetMember.role === "owner") {
    throw new AppError("FORBIDDEN", "Cannot change owner role", 403);
  }

  const currentUserRole = await getUserRole(req, organization.id);
  if (currentUserRole === "admin" && targetMember.role === "admin") {
    throw new AppError("FORBIDDEN", "Admins cannot modify other admins", 403);
  }

  const { role } = req.body;
  const updated = await storage.organizationMembers.update(targetMember.id, { role, updatedAt: new Date().toISOString() });
  res.json({ data: updated });
});

organizationsRouter.delete("/:id/members/:userId", requireAuth, apiRateLimiter, auditLog("delete", "organization_member"), async (req: AuthenticatedRequest, res) => {
  const organization = await storage.organizations.findById(req.params.id);
  if (!organization) {
    throw new AppError("NOT_FOUND", "Organization not found", 404);
  }

  await requireOrgRole(req, organization.id, ["owner", "admin"]);

  const targetMember = await storage.organizationMembers.findByUserIdAndOrgId(req.params.userId, organization.id);
  if (!targetMember) {
    throw new AppError("NOT_FOUND", "Member not found", 404);
  }

  if (targetMember.role === "owner") {
    throw new AppError("FORBIDDEN", "Cannot remove the owner", 403);
  }

  const currentUserRole = await getUserRole(req, organization.id);
  if (currentUserRole === "admin" && targetMember.role === "admin") {
    throw new AppError("FORBIDDEN", "Admins cannot remove other admins", 403);
  }

  await storage.organizationMembers.delete(targetMember.id);
  res.status(204).send();
});

organizationsRouter.post("/:id/members/:userId/accept", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const organization = await storage.organizations.findById(req.params.id);
  if (!organization) {
    throw new AppError("NOT_FOUND", "Organization not found", 404);
  }

  const member = await storage.organizationMembers.findByUserIdAndOrgId(req.params.userId, organization.id);
  if (!member) {
    throw new AppError("NOT_FOUND", "Invitation not found", 404);
  }

  if (member.userId !== req.user!.userId) {
    throw new AppError("FORBIDDEN", "Not authorized to accept this invitation", 403);
  }

  if (member.status === "active") {
    throw new AppError("CONFLICT", "Invitation already accepted", 409);
  }

  const now = new Date().toISOString();
  const updated = await storage.organizationMembers.update(member.id, {
    status: "active",
    acceptedAt: now,
    updatedAt: now,
  });

  res.json({ data: updated });
});

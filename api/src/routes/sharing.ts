import { Router } from "express";
import { z } from "zod";
import crypto from "crypto";
import { requireAuth, optionalAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { auditLog } from "../middleware/auditLog.js";
import { validate } from "../middleware/validation.js";
import { apiRateLimiter } from "../middleware/rateLimiter.js";
import { storage } from "../storage/inMemory.js";
import { AppError } from "../middleware/errorHandler.js";
import {
  ShareLink,
  Comment,
  CreateShareLinkRequest,
  UpdateShareLinkRequest,
  CreateCommentRequest,
  PaginationParams,
  Recipe,
  Batch,
} from "../types.js";
import { sortItems, paginateResponse } from "../utils/sort.js";
import { hashPassword as bcryptHash, verifyPassword as bcryptVerify } from "../utils/crypto.js";

export const sharingRouter = Router();

const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});

const createShareLinkSchema = z.object({
  recipeId: z.string().optional(),
  batchId: z.string().optional(),
  expiresIn: z.number().positive().optional(),
  password: z.string().min(4).max(100).optional(),
  allowComments: z.boolean().optional(),
});

const updateShareLinkSchema = z.object({
  expiresIn: z.number().positive().optional(),
  password: z.string().min(4).max(100).nullable().optional(),
  allowComments: z.boolean().optional(),
});

const createCommentSchema = z.object({
  userName: z.string().min(1).max(100),
  userEmail: z.string().email().optional(),
  content: z.string().min(1).max(2000),
});

async function generateToken(): Promise<string> {
  return crypto.randomBytes(32).toString("base64url");
}

async function hashPassword(password: string): Promise<string> {
  return bcryptHash(password);
}

async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcryptVerify(password, hash);
}

sharingRouter.post("/share/recipe", requireAuth, apiRateLimiter, auditLog("create", "share_link"), validate(createShareLinkSchema), async (req: AuthenticatedRequest, res) => {
  const { recipeId, batchId, expiresIn, password, allowComments } = req.body;

  if (!recipeId && !batchId) {
    throw new AppError("BAD_REQUEST", "Either recipeId or batchId is required", 400);
  }

  if (recipeId) {
    const recipe = await storage.recipes.findById(recipeId);
    if (!recipe) {
      throw new AppError("NOT_FOUND", "Recipe not found", 404);
    }

    if (recipe.userId !== req.user!.userId) {
      throw new AppError("FORBIDDEN", "Not authorized to share this recipe", 403);
    }
  }

  if (batchId) {
    const batch = await storage.batches.findById(batchId);
    if (!batch) {
      throw new AppError("NOT_FOUND", "Batch not found", 404);
    }

    if (batch.userId !== req.user!.userId) {
      throw new AppError("FORBIDDEN", "Not authorized to share this batch", 403);
    }
  }

  const token = await generateToken();
  const now = new Date().toISOString();
  const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : undefined;
  const passwordHash = password ? await hashPassword(password) : undefined;

  const shareLink: ShareLink = {
    id: crypto.randomUUID(),
    token,
    type: recipeId ? "recipe" : "batch",
    resourceId: recipeId ?? batchId!,
    userId: req.user!.userId,
    passwordHash,
    expiresAt,
    allowComments: allowComments ?? true,
    viewCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await storage.shareLinks.create(shareLink);

  const { passwordHash: _, ...safeShareLink } = shareLink;
  res.status(201).json({ data: safeShareLink });
});

sharingRouter.get("/share/recipe/:token", optionalAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const { token } = req.params;

  const shareLink = await storage.shareLinks.findByToken(token);
  if (!shareLink) {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.type !== "recipe") {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.expiresAt && new Date(shareLink.expiresAt) < new Date()) {
    throw new AppError("GONE", "Share link has expired", 410);
  }

  if (shareLink.passwordHash) {
    const providedPassword = req.query.password as string | undefined;
    if (!providedPassword || !(await verifyPassword(providedPassword, shareLink.passwordHash))) {
      res.status(401).json({ code: "PASSWORD_REQUIRED", message: "Password required" });
      return;
    }
  }

  await storage.shareLinks.incrementViewCount(shareLink.id);

  const recipe = await storage.recipes.findById(shareLink.resourceId);
  if (!recipe) {
    throw new AppError("NOT_FOUND", "Recipe not found", 404);
  }

  res.json({ data: { recipe, shareLink: { ...shareLink, passwordHash: undefined } } });
});

sharingRouter.delete("/share/recipe/:token", requireAuth, apiRateLimiter, auditLog("delete", "share_link"), async (req: AuthenticatedRequest, res) => {
  const { token } = req.params;

  const shareLink = await storage.shareLinks.findByToken(token);
  if (!shareLink) {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.type !== "recipe") {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.userId !== req.user!.userId) {
    throw new AppError("FORBIDDEN", "Not authorized to revoke this share link", 403);
  }

  await storage.shareLinks.delete(shareLink.id);
  res.status(204).send();
});

sharingRouter.post("/share/batch", requireAuth, apiRateLimiter, auditLog("create", "share_link"), validate(createShareLinkSchema), async (req: AuthenticatedRequest, res) => {
  const { recipeId, batchId, expiresIn, password, allowComments } = req.body;

  if (!recipeId && !batchId) {
    throw new AppError("BAD_REQUEST", "Either recipeId or batchId is required", 400);
  }

  if (recipeId) {
    const recipe = await storage.recipes.findById(recipeId);
    if (!recipe) {
      throw new AppError("NOT_FOUND", "Recipe not found", 404);
    }

    if (recipe.userId !== req.user!.userId) {
      throw new AppError("FORBIDDEN", "Not authorized to share this recipe", 403);
    }
  }

  if (batchId) {
    const batch = await storage.batches.findById(batchId);
    if (!batch) {
      throw new AppError("NOT_FOUND", "Batch not found", 404);
    }

    if (batch.userId !== req.user!.userId) {
      throw new AppError("FORBIDDEN", "Not authorized to share this batch", 403);
    }
  }

  const token = await generateToken();
  const now = new Date().toISOString();
  const expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : undefined;
  const passwordHash = password ? await hashPassword(password) : undefined;

  const shareLink: ShareLink = {
    id: crypto.randomUUID(),
    token,
    type: batchId ? "batch" : "recipe",
    resourceId: batchId ?? recipeId!,
    userId: req.user!.userId,
    passwordHash,
    expiresAt,
    allowComments: allowComments ?? true,
    viewCount: 0,
    createdAt: now,
    updatedAt: now,
  };

  await storage.shareLinks.create(shareLink);

  const { passwordHash: _, ...safeShareLink } = shareLink;
  res.status(201).json({ data: safeShareLink });
});

sharingRouter.get("/share/batch/:token", optionalAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const { token } = req.params;

  const shareLink = await storage.shareLinks.findByToken(token);
  if (!shareLink) {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.type !== "batch") {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.expiresAt && new Date(shareLink.expiresAt) < new Date()) {
    throw new AppError("GONE", "Share link has expired", 410);
  }

  if (shareLink.passwordHash) {
    const providedPassword = req.query.password as string | undefined;
    if (!providedPassword || !(await verifyPassword(providedPassword, shareLink.passwordHash))) {
      res.status(401).json({ code: "PASSWORD_REQUIRED", message: "Password required" });
      return;
    }
  }

  await storage.shareLinks.incrementViewCount(shareLink.id);

  const batch = await storage.batches.findById(shareLink.resourceId);
  if (!batch) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }

  res.json({ data: { batch, shareLink: { ...shareLink, passwordHash: undefined } } });
});

sharingRouter.delete("/share/batch/:token", requireAuth, apiRateLimiter, auditLog("delete", "share_link"), async (req: AuthenticatedRequest, res) => {
  const { token } = req.params;

  const shareLink = await storage.shareLinks.findByToken(token);
  if (!shareLink) {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.type !== "batch") {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.userId !== req.user!.userId) {
    throw new AppError("FORBIDDEN", "Not authorized to revoke this share link", 403);
  }

  await storage.shareLinks.delete(shareLink.id);
  res.status(204).send();
});

sharingRouter.get("/share/my-shares", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  const { page, limit, sortBy, sortOrder } = req.query as unknown as PaginationParams;

  const items = await storage.shareLinks.findByUserId(req.user!.userId);

  const filteredItems = items.filter((link) => {
    if (link.expiresAt && new Date(link.expiresAt) < new Date()) {
      return false;
    }
    return true;
  });

  const sortedItems = sortItems(filteredItems, sortBy, sortOrder);
  const response = paginateResponse(sortedItems, { page, limit, sortBy, sortOrder });

  const safeItems = response.data.map(({ passwordHash, ...link }) => link);
  res.json({ data: safeItems, meta: response.pagination });
});

sharingRouter.patch("/share/recipe/:token", requireAuth, apiRateLimiter, auditLog("update", "share_link"), validate(updateShareLinkSchema), async (req: AuthenticatedRequest, res) => {
  const { token } = req.params;

  const shareLink = await storage.shareLinks.findByToken(token);
  if (!shareLink) {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.type !== "recipe") {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.userId !== req.user!.userId) {
    throw new AppError("FORBIDDEN", "Not authorized to update this share link", 403);
  }

  const { expiresIn, password, allowComments } = req.body;
  const updateData: Partial<ShareLink> = { updatedAt: new Date().toISOString() };

  if (expiresIn !== undefined) {
    updateData.expiresAt = expiresIn ? new Date(Date.now() + expiresIn * 1000).toISOString() : undefined;
  }

  if (password !== undefined) {
    updateData.passwordHash = password ? await hashPassword(password) : undefined;
  }

  if (allowComments !== undefined) {
    updateData.allowComments = allowComments;
  }

  const updated = await storage.shareLinks.update(shareLink.id, updateData);
  const { passwordHash: _, ...safeShareLink } = updated!;
  res.json({ data: safeShareLink });
});

sharingRouter.post("/share/recipe/:token/comments", optionalAuth, apiRateLimiter, validate(createCommentSchema), async (req: AuthenticatedRequest, res) => {
  const { token } = req.params;

  const shareLink = await storage.shareLinks.findByToken(token);
  if (!shareLink) {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.type !== "recipe") {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.expiresAt && new Date(shareLink.expiresAt) < new Date()) {
    throw new AppError("GONE", "Share link has expired", 410);
  }

  if (!shareLink.allowComments) {
    throw new AppError("FORBIDDEN", "Comments are disabled for this share link", 403);
  }

  if (shareLink.passwordHash) {
    const providedPassword = req.query.password as string | undefined;
    if (!providedPassword || !(await verifyPassword(providedPassword, shareLink.passwordHash))) {
      res.status(401).json({ code: "PASSWORD_REQUIRED", message: "Password required" });
      return;
    }
  }

  const now = new Date().toISOString();
  const comment: Comment = {
    id: crypto.randomUUID(),
    shareToken: token,
    userId: req.user?.userId,
    userName: req.body.userName,
    userEmail: req.body.userEmail,
    content: req.body.content,
    createdAt: now,
    updatedAt: now,
  };

  await storage.comments.create(comment);
  res.status(201).json({ data: comment });
});

sharingRouter.get("/share/recipe/:token/comments", optionalAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const { token } = req.params;

  const shareLink = await storage.shareLinks.findByToken(token);
  if (!shareLink) {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.type !== "recipe") {
    throw new AppError("NOT_FOUND", "Share link not found", 404);
  }

  if (shareLink.expiresAt && new Date(shareLink.expiresAt) < new Date()) {
    throw new AppError("GONE", "Share link has expired", 410);
  }

  if (shareLink.passwordHash) {
    const providedPassword = req.query.password as string | undefined;
    if (!providedPassword || !(await verifyPassword(providedPassword, shareLink.passwordHash))) {
      res.status(401).json({ code: "PASSWORD_REQUIRED", message: "Password required" });
      return;
    }
  }

  const comments = await storage.comments.findByShareToken(token);
  res.json({ data: comments });
});

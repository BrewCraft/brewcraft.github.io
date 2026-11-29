import { Router, Response } from "express";
import { z } from "zod";
import crypto from "crypto";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { auditLog } from "../middleware/auditLog.js";
import { validate } from "../middleware/validation.js";
import { apiRateLimiter } from "../middleware/rateLimiter.js";
import { storage } from "../storage/inMemory.js";
import { AppError } from "../middleware/errorHandler.js";
import { EquipmentProfile, WaterProfile, MashProfile, FermentationProfile, StyleProfile, PaginationParams } from "../types.js";
import { sortItems, paginateResponse } from "../utils/sort.js";

export const profilesRouter = Router();

const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});

const equipmentProfileSchema = z.object({
  name: z.string().min(1).max(100),
  mashTunVolume: z.number().positive(),
  boilKettleVolume: z.number().positive(),
  evaporationRate: z.number().min(0),
  trubLoss: z.number().min(0),
  grainAbsorption: z.number().min(0),
  hopAbsorption: z.number().min(0),
  efficiency: z.number().min(0).max(100),
  notes: z.string().optional(),
  isDefault: z.boolean().optional(),
});

const waterProfileSchema = z.object({
  name: z.string().min(1).max(100),
  calcium: z.number().min(0),
  magnesium: z.number().min(0),
  sodium: z.number().min(0),
  sulfate: z.number().min(0),
  chloride: z.number().min(0),
  bicarbonate: z.number().min(0),
  ph: z.number().min(0).max(14).optional(),
  notes: z.string().optional(),
  isDefault: z.boolean().optional(),
});

const mashProfileSchema = z.object({
  name: z.string().min(1).max(100),
  steps: z.array(z.object({
    name: z.string(),
    type: z.enum(["infusion", "temperature", "decoction"]),
    stepTemp: z.number().min(0).max(100),
    stepTime: z.number().min(0),
    rampTime: z.number().min(0).optional(),
    endTemp: z.number().min(0).max(100).optional(),
    description: z.string().optional(),
  })).min(1),
  notes: z.string().optional(),
  isDefault: z.boolean().optional(),
});

const fermentationProfileSchema = z.object({
  name: z.string().min(1).max(100),
  steps: z.array(z.object({
    name: z.string(),
    type: z.enum(["primary", "secondary", "lagering", "bottling", "kegging"]),
    temperature: z.number().min(-10).max(50),
    duration: z.number().min(0),
    notes: z.string().optional(),
  })).min(1),
  notes: z.string().optional(),
  isDefault: z.boolean().optional(),
});

const styleProfileSchema = z.object({
  name: z.string().min(1).max(100),
  category: z.string(),
  subcategory: z.string(),
  ogMin: z.number().positive(),
  ogMax: z.number().positive(),
  fgMin: z.number().positive(),
  fgMax: z.number().positive(),
  ibuMin: z.number().min(0),
  ibuMax: z.number().min(0),
  srmMin: z.number().min(0),
  srmMax: z.number().min(0),
  abvMin: z.number().min(0),
  abvMax: z.number().min(0),
  description: z.string(),
  aroma: z.string(),
  appearance: z.string(),
  flavor: z.string(),
  mouthfeel: z.string(),
  impression: z.string(),
  examples: z.array(z.string()).optional(),
  isDefault: z.boolean().optional(),
});

async function handleList<T extends { userId: string; id: string }>(
  map: Map<string, T>,
  req: AuthenticatedRequest,
  res: Response,
  storage: { findByUserId: (userId: string) => Promise<T[]>; findDefault: (userId: string) => Promise<T | null> },
  defaultEndpoint: boolean
): Promise<void> {
  if (defaultEndpoint) {
    const profile = await storage.findDefault(req.user!.userId);
    res.json({ data: profile });
    return;
  }
  const items = sortItems(
    Array.from(map.values()).filter((p) => p.userId === req.user!.userId),
    req.query.sortBy as string,
    req.query.sortOrder as "asc" | "desc"
  );
  const { page, limit } = req.query as unknown as PaginationParams;
  const response = paginateResponse(items, { page, limit, sortBy: req.query.sortBy as string, sortOrder: req.query.sortOrder as "asc" | "desc" });
  res.json({ data: response.data, meta: response.pagination });
}

async function handleGet<T extends { userId: string; id: string }>(
  map: Map<string, T>,
  req: AuthenticatedRequest,
  res: Response
): Promise<void> {
  const profile = map.get(req.params.id);
  if (!profile || profile.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Profile not found", 404);
  }
  res.json({ data: profile });
}

async function handleCreate<T extends { id: string; userId: string; isDefault?: boolean; createdAt: string; updatedAt: string }>(
  map: Map<string, T>,
  req: AuthenticatedRequest,
  res: Response,
  storage: { create: (profile: T) => Promise<T>; setDefault?: (userId: string, id: string) => Promise<void> },
  isDefault: boolean,
  setDefaultFn?: (userId: string, id: string) => Promise<void>
): Promise<void> {
  const now = new Date().toISOString();
  const profile: T = {
    id: crypto.randomUUID(),
    userId: req.user!.userId,
    ...req.body,
    isDefault: isDefault ?? false,
    createdAt: now,
    updatedAt: now,
  } as T;
  await storage.create(profile);
  if (profile.isDefault && setDefaultFn) await setDefaultFn(req.user!.userId, profile.id);
  res.status(201).json({ data: profile });
}

async function handleUpdate<T extends { userId: string; id: string; isDefault?: boolean; updatedAt: string }>(
  map: Map<string, T>,
  req: AuthenticatedRequest,
  res: Response,
  storage: { update: (id: string, data: Partial<T>) => Promise<T | null>; setDefault?: (userId: string, id: string) => Promise<void> },
  setDefaultFn?: (userId: string, id: string) => Promise<void>
): Promise<void> {
  const profile = map.get(req.params.id);
  if (!profile || profile.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Profile not found", 404);
  }
  const updated = await storage.update(req.params.id, { ...req.body, updatedAt: new Date().toISOString() });
  if (req.body.isDefault && updated && setDefaultFn) await setDefaultFn(req.user!.userId, updated.id);
  res.json({ data: updated });
}

async function handleDelete<T extends { userId: string; id: string }>(
  map: Map<string, T>,
  req: AuthenticatedRequest,
  res: Response,
  storage: { delete: (id: string) => Promise<boolean> }
): Promise<void> {
  const profile = map.get(req.params.id);
  if (!profile || profile.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Profile not found", 404);
  }
  await storage.delete(req.params.id);
  res.status(204).send();
}

profilesRouter.get("/equipment", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  await handleList(storage.equipmentProfilesMap, req, res, storage.equipmentProfiles, false);
});

profilesRouter.get("/equipment/default", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  await handleList(storage.equipmentProfilesMap, req, res, storage.equipmentProfiles, true);
});

profilesRouter.post("/equipment", requireAuth, apiRateLimiter, auditLog("create", "equipment_profile"), validate(equipmentProfileSchema), async (req: AuthenticatedRequest, res) => {
  await handleCreate(storage.equipmentProfilesMap, req, res, storage.equipmentProfiles, req.body.isDefault ?? false, storage.equipmentProfiles.setDefault);
});

profilesRouter.get("/equipment/:id", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  await handleGet(storage.equipmentProfilesMap, req, res);
});

profilesRouter.put("/equipment/:id", requireAuth, apiRateLimiter, auditLog("update", "equipment_profile"), validate(equipmentProfileSchema), async (req: AuthenticatedRequest, res) => {
  await handleUpdate(storage.equipmentProfilesMap, req, res, storage.equipmentProfiles, storage.equipmentProfiles.setDefault);
});

profilesRouter.patch("/equipment/:id", requireAuth, apiRateLimiter, auditLog("update", "equipment_profile"), validate(equipmentProfileSchema.partial()), async (req: AuthenticatedRequest, res) => {
  await handleUpdate(storage.equipmentProfilesMap, req, res, storage.equipmentProfiles, storage.equipmentProfiles.setDefault);
});

profilesRouter.delete("/equipment/:id", requireAuth, apiRateLimiter, auditLog("delete", "equipment_profile"), async (req: AuthenticatedRequest, res) => {
  await handleDelete(storage.equipmentProfilesMap, req, res, storage.equipmentProfiles);
});

profilesRouter.get("/water", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  await handleList(storage.waterProfilesMap, req, res, storage.waterProfiles, false);
});

profilesRouter.get("/water/default", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  await handleList(storage.waterProfilesMap, req, res, storage.waterProfiles, true);
});

profilesRouter.post("/water", requireAuth, apiRateLimiter, auditLog("create", "water_profile"), validate(waterProfileSchema), async (req: AuthenticatedRequest, res) => {
  await handleCreate(storage.waterProfilesMap, req, res, storage.waterProfiles, req.body.isDefault ?? false, storage.waterProfiles.setDefault);
});

profilesRouter.get("/water/:id", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  await handleGet(storage.waterProfilesMap, req, res);
});

profilesRouter.put("/water/:id", requireAuth, apiRateLimiter, auditLog("update", "water_profile"), validate(waterProfileSchema), async (req: AuthenticatedRequest, res) => {
  await handleUpdate(storage.waterProfilesMap, req, res, storage.waterProfiles, storage.waterProfiles.setDefault);
});

profilesRouter.patch("/water/:id", requireAuth, apiRateLimiter, auditLog("update", "water_profile"), validate(waterProfileSchema.partial()), async (req: AuthenticatedRequest, res) => {
  await handleUpdate(storage.waterProfilesMap, req, res, storage.waterProfiles, storage.waterProfiles.setDefault);
});

profilesRouter.delete("/water/:id", requireAuth, apiRateLimiter, auditLog("delete", "water_profile"), async (req: AuthenticatedRequest, res) => {
  await handleDelete(storage.waterProfilesMap, req, res, storage.waterProfiles);
});

profilesRouter.get("/mash", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  await handleList(storage.mashProfilesMap, req, res, storage.mashProfiles, false);
});

profilesRouter.get("/mash/default", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  await handleList(storage.mashProfilesMap, req, res, storage.mashProfiles, true);
});

profilesRouter.post("/mash", requireAuth, apiRateLimiter, auditLog("create", "mash_profile"), validate(mashProfileSchema), async (req: AuthenticatedRequest, res) => {
  await handleCreate(storage.mashProfilesMap, req, res, storage.mashProfiles, req.body.isDefault ?? false, storage.mashProfiles.setDefault);
});

profilesRouter.get("/mash/:id", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  await handleGet(storage.mashProfilesMap, req, res);
});

profilesRouter.put("/mash/:id", requireAuth, apiRateLimiter, auditLog("update", "mash_profile"), validate(mashProfileSchema), async (req: AuthenticatedRequest, res) => {
  await handleUpdate(storage.mashProfilesMap, req, res, storage.mashProfiles, storage.mashProfiles.setDefault);
});

profilesRouter.patch("/mash/:id", requireAuth, apiRateLimiter, auditLog("update", "mash_profile"), validate(mashProfileSchema.partial()), async (req: AuthenticatedRequest, res) => {
  await handleUpdate(storage.mashProfilesMap, req, res, storage.mashProfiles, storage.mashProfiles.setDefault);
});

profilesRouter.delete("/mash/:id", requireAuth, apiRateLimiter, auditLog("delete", "mash_profile"), async (req: AuthenticatedRequest, res) => {
  await handleDelete(storage.mashProfilesMap, req, res, storage.mashProfiles);
});

profilesRouter.get("/fermentation", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  await handleList(storage.fermentationProfilesMap, req, res, storage.fermentationProfiles, false);
});

profilesRouter.get("/fermentation/default", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  await handleList(storage.fermentationProfilesMap, req, res, storage.fermentationProfiles, true);
});

profilesRouter.post("/fermentation", requireAuth, apiRateLimiter, auditLog("create", "fermentation_profile"), validate(fermentationProfileSchema), async (req: AuthenticatedRequest, res) => {
  await handleCreate(storage.fermentationProfilesMap, req, res, storage.fermentationProfiles, req.body.isDefault ?? false, storage.fermentationProfiles.setDefault);
});

profilesRouter.get("/fermentation/:id", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  await handleGet(storage.fermentationProfilesMap, req, res);
});

profilesRouter.put("/fermentation/:id", requireAuth, apiRateLimiter, auditLog("update", "fermentation_profile"), validate(fermentationProfileSchema), async (req: AuthenticatedRequest, res) => {
  await handleUpdate(storage.fermentationProfilesMap, req, res, storage.fermentationProfiles, storage.fermentationProfiles.setDefault);
});

profilesRouter.patch("/fermentation/:id", requireAuth, apiRateLimiter, auditLog("update", "fermentation_profile"), validate(fermentationProfileSchema.partial()), async (req: AuthenticatedRequest, res) => {
  await handleUpdate(storage.fermentationProfilesMap, req, res, storage.fermentationProfiles, storage.fermentationProfiles.setDefault);
});

profilesRouter.delete("/fermentation/:id", requireAuth, apiRateLimiter, auditLog("delete", "fermentation_profile"), async (req: AuthenticatedRequest, res) => {
  await handleDelete(storage.fermentationProfilesMap, req, res, storage.fermentationProfiles);
});

profilesRouter.get("/styles", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  const items = sortItems(
    Array.from(storage.styleProfilesMap.values()).filter((p) => p.userId === req.user!.userId),
    req.query.sortBy as string,
    req.query.sortOrder as "asc" | "desc"
  );
  const { page, limit } = req.query as unknown as PaginationParams;
  const response = paginateResponse(items, { page, limit, sortBy: req.query.sortBy as string, sortOrder: req.query.sortOrder as "asc" | "desc" });
  res.json({ data: response.data, meta: response.pagination });
});

profilesRouter.post("/styles", requireAuth, apiRateLimiter, auditLog("create", "style_profile"), validate(styleProfileSchema), async (req: AuthenticatedRequest, res) => {
  await handleCreate(storage.styleProfilesMap, req, res, storage.styleProfiles, req.body.isDefault ?? false);
});

profilesRouter.get("/styles/:id", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  await handleGet(storage.styleProfilesMap, req, res);
});

profilesRouter.put("/styles/:id", requireAuth, apiRateLimiter, auditLog("update", "style_profile"), validate(styleProfileSchema), async (req: AuthenticatedRequest, res) => {
  await handleUpdate(storage.styleProfilesMap, req, res, storage.styleProfiles);
});

profilesRouter.patch("/styles/:id", requireAuth, apiRateLimiter, auditLog("update", "style_profile"), validate(styleProfileSchema.partial()), async (req: AuthenticatedRequest, res) => {
  await handleUpdate(storage.styleProfilesMap, req, res, storage.styleProfiles);
});

profilesRouter.delete("/styles/:id", requireAuth, apiRateLimiter, auditLog("delete", "style_profile"), async (req: AuthenticatedRequest, res) => {
  await handleDelete(storage.styleProfilesMap, req, res, storage.styleProfiles);
});

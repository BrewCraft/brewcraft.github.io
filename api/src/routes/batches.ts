import { Router } from "express";
import { z } from "zod";
import crypto from "crypto";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { auditLog } from "../middleware/auditLog.js";
import { validate } from "../middleware/validation.js";
import { apiRateLimiter } from "../middleware/rateLimiter.js";
import { storage } from "../storage/inMemory.js";
import { AppError } from "../middleware/errorHandler.js";
import { Batch, PaginationParams } from "../types.js";
import { sortItems, paginateResponse } from "../utils/sort.js";
import { emitBatchEvent } from "../webhooks/events.js";
import { emitMeasurementEvent } from "../webhooks/events.js";
import { emitAlertEvent } from "../webhooks/events.js";
import { emitInventoryEvent } from "../webhooks/events.js";

export const batchesRouter = Router();

const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  status: z.enum(["planned", "brewing", "fermenting", "conditioning", "completed", "archived"]).optional(),
  recipeId: z.string().uuid().optional(),
});

const createBatchSchema = z.object({
  recipeId: z.string().uuid(),
  name: z.string().min(1).max(200),
  status: z.enum(["planned", "brewing", "fermenting", "conditioning", "completed", "archived"]).optional(),
  brewDate: z.string().optional(),
  notes: z.string().optional(),
});

const updateBatchSchema = createBatchSchema.partial().extend({
  actualOg: z.number().positive().optional(),
  actualFg: z.number().positive().optional(),
  actualAbv: z.number().min(0).max(100).optional(),
  actualIbu: z.number().min(0).optional(),
  actualSrm: z.number().min(0).optional(),
  volume: z.number().positive().optional(),
  bottleDate: z.string().optional(),
});

const fermentationLogSchema = z.object({
  gravity: z.number().positive().optional(),
  temperature: z.number().min(-10).max(50).optional(),
  ph: z.number().min(0).max(14).optional(),
  notes: z.string().optional(),
});

const measurementSchema = z.object({
  date: z.string().datetime(),
  gravity: z.number().positive().optional(),
  temperature: z.number().min(-10).max(50).optional(),
  ph: z.number().min(0).max(14).optional(),
  notes: z.string().optional(),
});

batchesRouter.get("/", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  const { page, limit, sortBy, sortOrder, status, recipeId } = req.query as unknown as PaginationParams & {
    status?: string;
    recipeId?: string;
  };

  let items = Array.from(storage.batchesMap.values()).filter((b) => b.userId === req.user!.userId);

  if (status) {
    items = items.filter((b) => b.status === status);
  }
  if (recipeId) {
    items = items.filter((b) => b.recipeId === recipeId);
  }

  items = sortItems(items, sortBy, sortOrder);
  const response = paginateResponse(items, { page, limit, sortBy, sortOrder });
  res.json({ data: response.data, meta: response.pagination });
});

batchesRouter.post("/", requireAuth, apiRateLimiter, auditLog("create", "batch"), validate(createBatchSchema), async (req: AuthenticatedRequest, res) => {
  const recipe = await storage.recipes.findById(req.body.recipeId);
  if (!recipe || recipe.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Recipe not found", 404);
  }

  const now = new Date().toISOString();
  const batch: Batch = {
    id: crypto.randomUUID(),
    userId: req.user!.userId,
    recipeId: req.body.recipeId,
    recipeSnapshot: recipe,
    name: req.body.name,
    status: req.body.status ?? "planned",
    brewDate: req.body.brewDate,
    notes: req.body.notes,
    fermentationLog: [],
    createdAt: now,
    updatedAt: now,
  };

  await storage.batches.create(batch);
  emitBatchEvent(req.user!.userId, "created", { id: batch.id, name: batch.name, status: batch.status, recipeId: batch.recipeId }).catch((err) => {
    console.error("Failed to emit batch.created webhook:", err);
  });
  res.status(201).json({ data: batch });
});

batchesRouter.get("/:id", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const batch = await storage.batches.findById(req.params.id);
  if (!batch || batch.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }
  res.json({ data: batch });
});

batchesRouter.put("/:id", requireAuth, apiRateLimiter, auditLog("update", "batch"), validate(updateBatchSchema), async (req: AuthenticatedRequest, res) => {
  const batch = await storage.batches.findById(req.params.id);
  if (!batch || batch.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }
  const previousStatus = batch.status;
  const updated = await storage.batches.update(req.params.id, { ...req.body, updatedAt: new Date().toISOString() });
  emitBatchEvent(req.user!.userId, "updated", { id: updated!.id, name: updated!.name, status: updated!.status, recipeId: updated!.recipeId }).catch((err) => {
    console.error("Failed to emit batch.updated webhook:", err);
  });
  
  if (previousStatus !== updated!.status && updated!.status === "completed") {
    emitBatchEvent(req.user!.userId, "completed", { id: updated!.id, name: updated!.name, status: updated!.status, recipeId: updated!.recipeId }).catch((err) => {
      console.error("Failed to emit batch.completed webhook:", err);
    });
  }
  res.json({ data: updated });
});

batchesRouter.patch("/:id", requireAuth, apiRateLimiter, auditLog("update", "batch"), validate(updateBatchSchema), async (req: AuthenticatedRequest, res) => {
  const batch = await storage.batches.findById(req.params.id);
  if (!batch || batch.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }
  const previousStatus = batch.status;
  const updated = await storage.batches.update(req.params.id, { ...req.body, updatedAt: new Date().toISOString() });
  emitBatchEvent(req.user!.userId, "updated", { id: updated!.id, name: updated!.name, status: updated!.status, recipeId: updated!.recipeId }).catch((err) => {
    console.error("Failed to emit batch.updated webhook:", err);
  });
  
  if (previousStatus !== updated!.status && updated!.status === "completed") {
    emitBatchEvent(req.user!.userId, "completed", { id: updated!.id, name: updated!.name, status: updated!.status, recipeId: updated!.recipeId }).catch((err) => {
      console.error("Failed to emit batch.completed webhook:", err);
    });
  }
  res.json({ data: updated });
});

batchesRouter.delete("/:id", requireAuth, apiRateLimiter, auditLog("delete", "batch"), async (req: AuthenticatedRequest, res) => {
  const batch = await storage.batches.findById(req.params.id);
  if (!batch || batch.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }
  await storage.batches.delete(req.params.id);
  emitBatchEvent(req.user!.userId, "deleted", { id: batch.id, name: batch.name, status: batch.status, recipeId: batch.recipeId }).catch((err) => {
    console.error("Failed to emit batch.deleted webhook:", err);
  });
  res.status(204).send();
});

batchesRouter.post("/:id/measurements", requireAuth, apiRateLimiter, auditLog("create", "measurement"), validate(measurementSchema), async (req: AuthenticatedRequest, res) => {
  const batch = await storage.batches.findById(req.params.id);
  if (!batch || batch.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }

  const measurement = {
    id: crypto.randomUUID(),
    batchId: req.params.id,
    ...req.body,
    createdAt: new Date().toISOString(),
  };

  await storage.batchMeasurements.add(req.params.id, measurement);
  emitMeasurementEvent(req.user!.userId, req.params.id, measurement).catch((err) => {
    console.error("Failed to emit fermentation.measurement webhook:", err);
  });
  res.status(201).json({ data: measurement });
});

batchesRouter.get("/:id/measurements", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  const batch = await storage.batches.findById(req.params.id);
  if (!batch || batch.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }

  const { page, limit } = req.query as unknown as PaginationParams;
  const result = await storage.batchMeasurements.findByBatchId(req.params.id, { page, limit, sortBy: "date", sortOrder: "asc" });
  res.json({ data: result.data, meta: result.pagination });
});

batchesRouter.put("/:id/measurements/:measurementId", requireAuth, apiRateLimiter, auditLog("update", "measurement"), validate(measurementSchema), async (req: AuthenticatedRequest, res) => {
  const batch = await storage.batches.findById(req.params.id);
  if (!batch || batch.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }

  const updated = await storage.batchMeasurements.update(req.params.measurementId, req.body);
  if (!updated) throw new AppError("NOT_FOUND", "Measurement not found", 404);
  emitMeasurementEvent(req.user!.userId, req.params.id, updated).catch((err) => {
    console.error("Failed to emit fermentation.measurement webhook:", err);
  });
  res.json({ data: updated });
});

batchesRouter.delete("/:id/measurements/:measurementId", requireAuth, apiRateLimiter, auditLog("delete", "measurement"), async (req: AuthenticatedRequest, res) => {
  const batch = await storage.batches.findById(req.params.id);
  if (!batch || batch.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }

  const measurement = await storage.batchMeasurements.findById(req.params.measurementId);
  if (!measurement) throw new AppError("NOT_FOUND", "Measurement not found", 404);
  
  await storage.batchMeasurements.delete(req.params.measurementId);
  emitMeasurementEvent(req.user!.userId, req.params.id, measurement).catch((err) => {
    console.error("Failed to emit fermentation.measurement webhook:", err);
  });
  res.status(204).send();
});

batchesRouter.post("/:id/deduct-inventory", requireAuth, apiRateLimiter, auditLog("deduct", "inventory"), async (req: AuthenticatedRequest, res) => {
  const batch = await storage.batches.findById(req.params.id);
  if (!batch || batch.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }

  const recipe = batch.recipeSnapshot;
  const deducted: string[] = [];

  for (const ingredient of recipe.ingredients) {
    const items = Array.from(storage.inventoryMap.values()).filter(
      (i) => i.userId === req.user!.userId && i.name.toLowerCase() === ingredient.name.toLowerCase() && i.type === ingredient.type
    );

    for (const item of items) {
      if (item.amount >= ingredient.amount) {
        await storage.inventory.adjustAmount(item.id, -ingredient.amount);
        deducted.push(item.id);
        emitInventoryEvent(req.user!.userId, "updated", { id: item.id, name: item.name, type: item.type, amount: item.amount - ingredient.amount, unit: item.unit }).catch((err) => {
          console.error("Failed to emit inventory.changed webhook:", err);
        });
        break;
      }
    }
  }

  res.json({ data: { deductedItems: deducted } });
});

batchesRouter.get("/:id/shopping-list", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const batch = await storage.batches.findById(req.params.id);
  if (!batch || batch.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Batch not found", 404);
  }

  const recipe = batch.recipeSnapshot;
  const shoppingList = [];

  for (const ingredient of recipe.ingredients) {
    const items = Array.from(storage.inventoryMap.values()).filter(
      (i) => i.userId === req.user!.userId && i.name.toLowerCase() === ingredient.name.toLowerCase() && i.type === ingredient.type
    );

    const available = items.reduce((sum, item) => sum + item.amount, 0);
    const needed = Math.max(0, ingredient.amount - available);

    if (needed > 0) {
      shoppingList.push({
        name: ingredient.name,
        type: ingredient.type,
        neededAmount: needed,
        unit: ingredient.unit,
        availableAmount: available,
      });
    }
  }

  res.json({ data: shoppingList });
});

import { Router } from "express";
import { z } from "zod";
import crypto from "crypto";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { auditLog } from "../middleware/auditLog.js";
import { validate } from "../middleware/validation.js";
import { apiRateLimiter } from "../middleware/rateLimiter.js";
import { storage } from "../storage/inMemory.js";
import { AppError } from "../middleware/errorHandler.js";
import { Timer, PaginationParams } from "../types.js";
import { sortItems, paginateResponse } from "../utils/sort.js";
import { emitTimerEvent } from "../webhooks/events.js";

export const timersRouter = Router();

const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  batchId: z.string().uuid().optional(),
  recipeId: z.string().uuid().optional(),
  deviceId: z.string().optional(),
});

const createTimerSchema = z.object({
  batchId: z.string().uuid().optional(),
  recipeId: z.string().uuid().optional(),
  deviceId: z.string().optional(),
  name: z.string().min(1).max(100),
  duration: z.number().positive(),
  autoStart: z.boolean().optional(),
  repeat: z.boolean().optional(),
});

const updateTimerSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  duration: z.number().positive().optional(),
  autoStart: z.boolean().optional(),
  repeat: z.boolean().optional(),
  status: z.enum(["idle", "running", "paused", "completed"]).optional(),
  remainingTime: z.number().min(0).optional(),
  updatedAt: z.string().datetime(),
});

timersRouter.get("/", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  const { page, limit, sortBy, sortOrder, batchId, recipeId, deviceId } = req.query as unknown as PaginationParams & {
    batchId?: string;
    recipeId?: string;
    deviceId?: string;
  };

  let items = Array.from(storage.timersMap.values()).filter((t) => t.userId === req.user!.userId);

  if (batchId) items = items.filter((t) => t.batchId === batchId);
  if (recipeId) items = items.filter((t) => t.recipeId === recipeId);
  if (deviceId) items = items.filter((t) => t.deviceId === deviceId);

  items = sortItems(items, sortBy, sortOrder);
  const response = paginateResponse(items, { page, limit, sortBy, sortOrder });
  res.json({ data: response.data, meta: response.pagination });
});

timersRouter.post("/", requireAuth, apiRateLimiter, auditLog("create", "timer"), validate(createTimerSchema), async (req: AuthenticatedRequest, res) => {
  const now = new Date().toISOString();
  const timer: Timer = {
    id: crypto.randomUUID(),
    userId: req.user!.userId,
    batchId: req.body.batchId,
    recipeId: req.body.recipeId,
    deviceId: req.body.deviceId,
    name: req.body.name,
    duration: req.body.duration,
    remainingTime: req.body.duration,
    status: "idle",
    autoStart: req.body.autoStart ?? false,
    repeat: req.body.repeat ?? false,
    createdAt: now,
    updatedAt: now,
  };
  await storage.timers.create(timer);
  emitTimerEvent(req.user!.userId, "started", { id: timer.id, name: timer.name, batchId: timer.batchId, recipeId: timer.recipeId, duration: timer.duration, remainingTime: timer.remainingTime }).catch((err) => {
    console.error("Failed to emit timer.started webhook:", err);
  });
  res.status(201).json({ data: timer });
});

timersRouter.get("/:id", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const timer = await storage.timers.findById(req.params.id);
  if (!timer || timer.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Timer not found", 404);
  }
  res.json({ data: timer });
});

timersRouter.put("/:id", requireAuth, apiRateLimiter, auditLog("update", "timer"), validate(updateTimerSchema), async (req: AuthenticatedRequest, res) => {
  const timer = await storage.timers.findById(req.params.id);
  if (!timer || timer.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Timer not found", 404);
  }

  const ifMatch = req.headers["if-match"];
  if (ifMatch && ifMatch !== timer.updatedAt) {
    throw new AppError("CONFLICT", "Timer has been modified by another request", 409);
  }

  const previousStatus = timer.status;
  const updated = await storage.timers.update(req.params.id, { ...req.body, updatedAt: new Date().toISOString() });
  res.json({ data: updated });

  if (previousStatus !== updated!.status) {
    if (updated!.status === "running") {
      emitTimerEvent(req.user!.userId, "started", { id: updated!.id, name: updated!.name, batchId: updated!.batchId, recipeId: updated!.recipeId, duration: updated!.duration, remainingTime: updated!.remainingTime }).catch((err) => {
        console.error("Failed to emit timer.started webhook:", err);
      });
    } else if (updated!.status === "paused") {
      emitTimerEvent(req.user!.userId, "paused", { id: updated!.id, name: updated!.name, batchId: updated!.batchId, recipeId: updated!.recipeId, duration: updated!.duration, remainingTime: updated!.remainingTime }).catch((err) => {
        console.error("Failed to emit timer.paused webhook:", err);
      });
    } else if (updated!.status === "completed") {
      emitTimerEvent(req.user!.userId, "completed", { id: updated!.id, name: updated!.name, batchId: updated!.batchId, recipeId: updated!.recipeId, duration: updated!.duration, remainingTime: updated!.remainingTime }).catch((err) => {
        console.error("Failed to emit timer.completed webhook:", err);
      });
    }
  }
});

timersRouter.delete("/:id", requireAuth, apiRateLimiter, auditLog("delete", "timer"), async (req: AuthenticatedRequest, res) => {
  const timer = await storage.timers.findById(req.params.id);
  if (!timer || timer.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Timer not found", 404);
  }
  await storage.timers.softDelete(req.params.id);
  res.status(204).send();
});

timersRouter.post("/:id/start", requireAuth, apiRateLimiter, auditLog("start", "timer"), async (req: AuthenticatedRequest, res) => {
  const timer = await storage.timers.findById(req.params.id);
  if (!timer || timer.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Timer not found", 404);
  }
  const updated = await storage.timers.update(req.params.id, { status: "running", updatedAt: new Date().toISOString() });
  emitTimerEvent(req.user!.userId, "started", { id: updated!.id, name: updated!.name, batchId: updated!.batchId, recipeId: updated!.recipeId, duration: updated!.duration, remainingTime: updated!.remainingTime }).catch((err) => {
    console.error("Failed to emit timer.started webhook:", err);
  });
  res.json({ data: updated });
});

timersRouter.post("/:id/pause", requireAuth, apiRateLimiter, auditLog("pause", "timer"), async (req: AuthenticatedRequest, res) => {
  const timer = await storage.timers.findById(req.params.id);
  if (!timer || timer.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Timer not found", 404);
  }
  const updated = await storage.timers.update(req.params.id, { status: "paused", updatedAt: new Date().toISOString() });
  emitTimerEvent(req.user!.userId, "paused", { id: updated!.id, name: updated!.name, batchId: updated!.batchId, recipeId: updated!.recipeId, duration: updated!.duration, remainingTime: updated!.remainingTime }).catch((err) => {
    console.error("Failed to emit timer.paused webhook:", err);
  });
  res.json({ data: updated });
});

timersRouter.post("/:id/complete", requireAuth, apiRateLimiter, auditLog("complete", "timer"), async (req: AuthenticatedRequest, res) => {
  const timer = await storage.timers.findById(req.params.id);
  if (!timer || timer.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Timer not found", 404);
  }
  const updated = await storage.timers.update(req.params.id, { status: "completed", remainingTime: 0, updatedAt: new Date().toISOString() });
  emitTimerEvent(req.user!.userId, "completed", { id: updated!.id, name: updated!.name, batchId: updated!.batchId, recipeId: updated!.recipeId, duration: updated!.duration, remainingTime: updated!.remainingTime }).catch((err) => {
    console.error("Failed to emit timer.completed webhook:", err);
  });
  res.json({ data: updated });
});

timersRouter.post("/:id/reset", requireAuth, apiRateLimiter, auditLog("reset", "timer"), async (req: AuthenticatedRequest, res) => {
  const timer = await storage.timers.findById(req.params.id);
  if (!timer || timer.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Timer not found", 404);
  }
  const updated = await storage.timers.update(req.params.id, { status: "idle", remainingTime: timer.duration, updatedAt: new Date().toISOString() });
  res.json({ data: updated });
});

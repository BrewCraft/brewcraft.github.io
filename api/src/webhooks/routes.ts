import { Router } from "express";
import { z } from "zod";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { auditLog } from "../middleware/auditLog.js";
import { validate } from "../middleware/validation.js";
import { webhookRateLimiter } from "../middleware/rateLimiter.js";
import { AppError } from "../middleware/errorHandler.js";
import { webhookService } from "./service.js";
import type { WebhookEventType } from "./types.js";
import { PaginationParams } from "../types.js";
import { generateSecureRandom } from "../utils/crypto.js";

export const webhooksRouter = Router();

const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  status: z.enum(["pending", "success", "failed", "retrying"]).optional(),
});

const eventTypeSchema = z.enum([
  "recipe.created",
  "recipe.updated",
  "recipe.deleted",
  "batch.created",
  "batch.updated",
  "batch.completed",
  "inventory.changed",
  "fermentation.measurement",
  "fermentation.alert",
  "timer.started",
  "timer.paused",
  "timer.completed",
]);

const createWebhookSchema = z.object({
  name: z.string().min(1).max(100),
  url: z.string().url(),
  events: z.array(eventTypeSchema).min(1),
  enabled: z.boolean().optional(),
});

const updateWebhookSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  url: z.string().url().optional(),
  events: z.array(eventTypeSchema).min(1).optional(),
  enabled: z.boolean().optional(),
});

webhooksRouter.use(requireAuth);

webhooksRouter.get("/", webhookRateLimiter, async (req: AuthenticatedRequest, res) => {
  const webhooks = await webhookService.list(req.user!.userId);
  res.json({ data: webhooks.map((w) => ({ ...w, secret: undefined })) });
});

webhooksRouter.post("/", webhookRateLimiter, auditLog("create", "webhook"), validate(createWebhookSchema), async (req: AuthenticatedRequest, res) => {
  const webhook = await webhookService.register({
    userId: req.user!.userId,
    name: req.body.name,
    url: req.body.url,
    events: req.body.events,
    enabled: req.body.enabled ?? true,
  });
  res.status(201).json({ data: webhook });
});

webhooksRouter.get("/:id", async (req: AuthenticatedRequest, res) => {
  const webhook = await webhookService.get(req.params.id, req.user!.userId);
  if (!webhook) {
    throw new AppError("NOT_FOUND", "Webhook not found", 404);
  }
  res.json({ data: { ...webhook, secret: undefined } });
});

webhooksRouter.patch("/:id", webhookRateLimiter, auditLog("update", "webhook"), validate(updateWebhookSchema), async (req: AuthenticatedRequest, res) => {
  const webhook = await webhookService.update(req.params.id, req.user!.userId, req.body);
  if (!webhook) {
    throw new AppError("NOT_FOUND", "Webhook not found", 404);
  }
  res.json({ data: { ...webhook, secret: undefined } });
});

webhooksRouter.delete("/:id", auditLog("delete", "webhook"), async (req: AuthenticatedRequest, res) => {
  const deleted = await webhookService.delete(req.params.id, req.user!.userId);
  if (!deleted) {
    throw new AppError("NOT_FOUND", "Webhook not found", 404);
  }
  res.status(204).send();
});

webhooksRouter.post("/:id/test", webhookRateLimiter, auditLog("test", "webhook"), async (req: AuthenticatedRequest, res) => {
  const result = await webhookService.test(req.params.id, req.user!.userId);
  if (result.success) {
    res.json({ data: { success: true, responseCode: result.responseCode } });
  } else {
    res.status(400).json({ data: { success: false, error: result.error } });
  }
});

webhooksRouter.post("/:id/regenerate-secret", webhookRateLimiter, auditLog("regenerate_secret", "webhook"), async (req: AuthenticatedRequest, res) => {
  const webhook = await webhookService.get(req.params.id, req.user!.userId);
  if (!webhook) {
    throw new AppError("NOT_FOUND", "Webhook not found", 404);
  }

  const newSecret = generateSecureRandom(32);
  const updated = await webhookService.update(req.params.id, req.user!.userId, { secret: newSecret });
  res.json({ data: { secret: newSecret } });
});

webhooksRouter.get("/:id/deliveries", validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  const params = req.query as unknown as PaginationParams & { status?: string };
  const result = await webhookService.getDeliveries(req.params.id, req.user!.userId, params);
  res.json({ data: result.data, meta: result.pagination });
});

export { eventTypeSchema };

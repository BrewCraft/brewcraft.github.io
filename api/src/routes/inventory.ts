import { Router } from "express";
import { z } from "zod";
import crypto from "crypto";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { auditLog } from "../middleware/auditLog.js";
import { validate } from "../middleware/validation.js";
import { apiRateLimiter } from "../middleware/rateLimiter.js";
import { storage } from "../storage/inMemory.js";
import { AppError } from "../middleware/errorHandler.js";
import { InventoryItem, PaginationParams } from "../types.js";
import { sortItems, paginateResponse } from "../utils/sort.js";
import { emitInventoryEvent } from "../webhooks/events.js";

export const inventoryRouter = Router();

const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  kind: z.enum(["grain", "hop", "yeast", "adjunct", "water", "misc", "equipment"]).optional(),
  lowStock: z.coerce.boolean().optional(),
});

const inventoryItemSchema = z.object({
  name: z.string().min(1).max(200),
  type: z.enum(["grain", "hop", "yeast", "adjunct", "water", "misc", "equipment"]),
  amount: z.number().min(0),
  unit: z.string(),
  location: z.string().optional(),
  cost: z.number().min(0).optional(),
  supplier: z.string().optional(),
  lotNumber: z.string().optional(),
  expirationDate: z.string().optional(),
  notes: z.string().optional(),
});

const bulkUpsertSchema = z.object({
  items: z.array(inventoryItemSchema.extend({ id: z.string().uuid().optional() })).min(1).max(100),
});

inventoryRouter.get("/", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  const { page, limit, sortBy, sortOrder, kind, lowStock } = req.query as unknown as PaginationParams & {
    kind?: string;
    lowStock?: boolean;
  };

  let items = Array.from(storage.inventoryMap.values()).filter((i) => i.userId === req.user!.userId);

  if (kind) {
    items = items.filter((i) => i.type === kind);
  }
  if (lowStock) {
    items = items.filter((i) => i.amount <= 10);
  }

  items = sortItems(items, sortBy, sortOrder);
  const response = paginateResponse(items, { page, limit, sortBy, sortOrder });
  res.json({ data: response.data, meta: response.pagination });
});

inventoryRouter.post("/", requireAuth, apiRateLimiter, auditLog("create", "inventory"), validate(inventoryItemSchema), async (req: AuthenticatedRequest, res) => {
  const now = new Date().toISOString();
  const item: InventoryItem = {
    id: crypto.randomUUID(),
    userId: req.user!.userId,
    ...req.body,
    createdAt: now,
    updatedAt: now,
  };
  await storage.inventory.create(item);
  emitInventoryEvent(req.user!.userId, "created", { id: item.id, name: item.name, type: item.type, amount: item.amount, unit: item.unit }).catch((err) => {
    console.error("Failed to emit inventory.changed webhook:", err);
  });
  res.status(201).json({ data: item });
});

inventoryRouter.get("/:id", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const item = await storage.inventory.findById(req.params.id);
  if (!item || item.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Inventory item not found", 404);
  }
  res.json({ data: item });
});

inventoryRouter.put("/:id", requireAuth, apiRateLimiter, auditLog("update", "inventory"), validate(inventoryItemSchema), async (req: AuthenticatedRequest, res) => {
  const item = await storage.inventory.findById(req.params.id);
  if (!item || item.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Inventory item not found", 404);
  }
  const updated = await storage.inventory.update(req.params.id, { ...req.body, updatedAt: new Date().toISOString() });
  emitInventoryEvent(req.user!.userId, "updated", { id: updated!.id, name: updated!.name, type: updated!.type, amount: updated!.amount, unit: updated!.unit }).catch((err) => {
    console.error("Failed to emit inventory.changed webhook:", err);
  });
  res.json({ data: updated });
});

inventoryRouter.patch("/:id", requireAuth, apiRateLimiter, auditLog("update", "inventory"), validate(inventoryItemSchema.partial()), async (req: AuthenticatedRequest, res) => {
  const item = await storage.inventory.findById(req.params.id);
  if (!item || item.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Inventory item not found", 404);
  }
  const updated = await storage.inventory.update(req.params.id, { ...req.body, updatedAt: new Date().toISOString() });
  emitInventoryEvent(req.user!.userId, "updated", { id: updated!.id, name: updated!.name, type: updated!.type, amount: updated!.amount, unit: updated!.unit }).catch((err) => {
    console.error("Failed to emit inventory.changed webhook:", err);
  });
  res.json({ data: updated });
});

inventoryRouter.delete("/:id", requireAuth, apiRateLimiter, auditLog("delete", "inventory"), async (req: AuthenticatedRequest, res) => {
  const item = await storage.inventory.findById(req.params.id);
  if (!item || item.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Inventory item not found", 404);
  }
  await storage.inventory.delete(req.params.id);
  emitInventoryEvent(req.user!.userId, "deleted", { id: item.id, name: item.name, type: item.type, amount: item.amount, unit: item.unit }).catch((err) => {
    console.error("Failed to emit inventory.changed webhook:", err);
  });
  res.status(204).send();
});

inventoryRouter.post("/bulk", requireAuth, apiRateLimiter, auditLog("bulk_upsert", "inventory"), validate(bulkUpsertSchema), async (req: AuthenticatedRequest, res) => {
  const now = new Date().toISOString();
  const results: InventoryItem[] = [];

  for (const itemData of req.body.items) {
    if (itemData.id) {
      const existing = await storage.inventory.findById(itemData.id);
      if (existing && existing.userId === req.user!.userId) {
        const { id, ...updateData } = itemData;
        const updated = await storage.inventory.update(id, { ...updateData, updatedAt: now });
        if (updated) {
          results.push(updated);
          emitInventoryEvent(req.user!.userId, "updated", { id: updated.id, name: updated.name, type: updated.type, amount: updated.amount, unit: updated.unit }).catch((err) => {
            console.error("Failed to emit inventory.changed webhook:", err);
          });
        }
      } else {
        const item: InventoryItem = {
          id: itemData.id,
          userId: req.user!.userId,
          ...itemData,
          createdAt: now,
          updatedAt: now,
        };
        await storage.inventory.create(item);
        results.push(item);
        emitInventoryEvent(req.user!.userId, "created", { id: item.id, name: item.name, type: item.type, amount: item.amount, unit: item.unit }).catch((err) => {
          console.error("Failed to emit inventory.changed webhook:", err);
        });
      }
    } else {
      const item: InventoryItem = {
        id: crypto.randomUUID(),
        userId: req.user!.userId,
        ...itemData,
        createdAt: now,
        updatedAt: now,
      };
      await storage.inventory.create(item);
      results.push(item);
      emitInventoryEvent(req.user!.userId, "created", { id: item.id, name: item.name, type: item.type, amount: item.amount, unit: item.unit }).catch((err) => {
        console.error("Failed to emit inventory.changed webhook:", err);
      });
    }
  }

  res.json({ data: results });
});

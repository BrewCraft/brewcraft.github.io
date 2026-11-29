import { webhookService } from "./service.js";
import type { WebhookEventType } from "./types.js";

interface RecipeData {
  id: string;
  name: string;
  [key: string]: unknown;
}

interface BatchData {
  id: string;
  name: string;
  status: string;
  recipeId: string;
  [key: string]: unknown;
}

interface InventoryData {
  id: string;
  name: string;
  type: string;
  amount: number;
  unit: string;
  [key: string]: unknown;
}

interface MeasurementData {
  id: string;
  date: string;
  gravity?: number;
  temperature?: number;
  ph?: number;
  notes?: string;
}

interface AlertData {
  id: string;
  type: string;
  message: string;
  severity: "info" | "warning" | "critical";
  [key: string]: unknown;
}

interface TimerData {
  id: string;
  name: string;
  batchId?: string;
  recipeId?: string;
  duration: number;
  remainingTime: number;
  [key: string]: unknown;
}

export async function emitRecipeEvent(
  userId: string,
  action: "created" | "updated" | "deleted",
  recipe: RecipeData
): Promise<void> {
  const eventType = `recipe.${action}` as WebhookEventType;
  await webhookService.triggerEvent(eventType, { recipe }, userId);
}

export async function emitBatchEvent(
  userId: string,
  action: "created" | "updated" | "deleted" | "completed",
  batch: BatchData
): Promise<void> {
  const eventType = `batch.${action}` as WebhookEventType;
  await webhookService.triggerEvent(eventType, { batch }, userId);
}

export async function emitInventoryEvent(
  userId: string,
  action: "created" | "updated" | "deleted" | "low_stock",
  item: InventoryData
): Promise<void> {
  await webhookService.triggerEvent("inventory.changed", { action, item }, userId);
}

export async function emitMeasurementEvent(
  userId: string,
  batchId: string,
  measurement: MeasurementData
): Promise<void> {
  await webhookService.triggerEvent("fermentation.measurement", { batchId, measurement }, userId);
}

export async function emitAlertEvent(
  userId: string,
  batchId: string,
  alert: AlertData
): Promise<void> {
  await webhookService.triggerEvent("fermentation.alert", { batchId, alert }, userId);
}

export async function emitTimerEvent(
  userId: string,
  action: "started" | "paused" | "completed",
  timer: TimerData
): Promise<void> {
  const eventType = `timer.${action}` as WebhookEventType;
  await webhookService.triggerEvent(eventType, { timer }, userId);
}

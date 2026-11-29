export type WebhookEventType =
  | "recipe.created"
  | "recipe.updated"
  | "recipe.deleted"
  | "batch.created"
  | "batch.updated"
  | "batch.deleted"
  | "batch.completed"
  | "inventory.changed"
  | "fermentation.measurement"
  | "fermentation.alert"
  | "timer.started"
  | "timer.paused"
  | "timer.completed";

export interface WebhookEvent {
  id: string;
  type: WebhookEventType;
  timestamp: string;
  data: unknown;
  webhookId: string;
}

export interface Webhook {
  id: string;
  userId: string;
  name: string;
  url: string;
  secret: string;
  events: WebhookEventType[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastTriggeredAt?: string;
  failureCount: number;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  eventId: string;
  url: string;
  payload: string;
  signature: string;
  status: "pending" | "success" | "failed" | "retrying";
  attempt: number;
  responseCode?: number;
  responseBody?: string;
  error?: string;
  createdAt: string;
  completedAt?: string;
}

export interface WebhookQueueItem {
  id: string;
  webhookId: string;
  eventId: string;
  attempt: number;
  nextRetryAt: string;
  scheduledAt: string;
}

export interface WebhookPayload {
  id: string;
  type: WebhookEventType;
  timestamp: string;
  data: unknown;
}

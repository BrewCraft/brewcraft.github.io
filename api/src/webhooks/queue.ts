import { config } from "../config.js";
import { logger } from "../logger.js";
import { storage } from "../storage/inMemory.js";
import { webhookService } from "./service.js";
import type { WebhookDelivery, Webhook, WebhookQueueItem } from "./types.js";

interface QueuedDelivery extends WebhookQueueItem {
  delivery: WebhookDelivery;
  webhook: Webhook;
}

class WebhookQueue {
  private queue: Map<string, QueuedDelivery> = new Map();
  private processing = false;
  private intervalId: NodeJS.Timeout | null = null;
  private readonly PROCESS_INTERVAL = 30000;

  constructor() {
    this.start();
  }

  start(): void {
    if (this.intervalId) return;
    this.intervalId = setInterval(() => this.processQueue(), this.PROCESS_INTERVAL);
    this.intervalId.unref();
    logger.info("Webhook queue started");
  }

  stop(): void {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
      logger.info("Webhook queue stopped");
    }
  }

  schedule(delivery: WebhookDelivery, webhook: Webhook): void {
    const queueItem: QueuedDelivery = {
      id: crypto.randomUUID(),
      webhookId: delivery.webhookId,
      eventId: delivery.eventId,
      attempt: delivery.attempt,
      nextRetryAt: new Date().toISOString(),
      scheduledAt: new Date().toISOString(),
      delivery,
      webhook,
    };

    this.queue.set(queueItem.id, queueItem);
    logger.debug({ deliveryId: delivery.id, webhookId: webhook.id }, "Delivery queued for processing");
  }

  scheduleRetry(delivery: WebhookDelivery, webhook: Webhook, attempt: number): void {
    const baseDelay = config.WEBHOOK_BASE_DELAY_MS;
    const maxDelay = config.WEBHOOK_MAX_DELAY_MS;
    const delay = Math.min(baseDelay * Math.pow(2, attempt - 1), maxDelay);
    const jitter = Math.random() * 0.3 * delay;
    const nextRetryAt = new Date(Date.now() + delay + jitter).toISOString();

    const queueItem: QueuedDelivery = {
      id: crypto.randomUUID(),
      webhookId: delivery.webhookId,
      eventId: delivery.eventId,
      attempt,
      nextRetryAt,
      scheduledAt: new Date().toISOString(),
      delivery: { ...delivery, attempt },
      webhook,
    };

    this.queue.set(queueItem.id, queueItem);
    logger.debug({ deliveryId: delivery.id, attempt, nextRetryAt }, "Delivery scheduled for retry");
  }

  async processQueue(): Promise<void> {
    if (this.processing) return;
    this.processing = true;

    const now = new Date();
    const dueItems: QueuedDelivery[] = [];

    for (const [id, item] of this.queue.entries()) {
      if (new Date(item.nextRetryAt) <= now) {
        dueItems.push(item);
        this.queue.delete(id);
      }
    }

    if (dueItems.length === 0) {
      this.processing = false;
      return;
    }

    logger.info({ count: dueItems.length }, "Processing webhook queue");

    for (const item of dueItems) {
      try {
        await webhookService.processDelivery(item.delivery, item.webhook);
      } catch (err) {
        logger.error({ err, deliveryId: item.delivery.id }, "Error processing webhook delivery");
      }
    }

    this.processing = false;
  }

  async shutdown(): Promise<void> {
    this.stop();
    logger.info({ queued: this.queue.size }, "Webhook queue shutting down, pending items will be lost");
    this.queue.clear();
  }

  getQueueSize(): number {
    return this.queue.size;
  }

  getPendingItems(): QueuedDelivery[] {
    return Array.from(this.queue.values());
  }
}

export const webhookQueue = new WebhookQueue();

process.on("SIGTERM", () => {
  webhookQueue.shutdown();
});

process.on("SIGINT", () => {
  webhookQueue.shutdown();
});

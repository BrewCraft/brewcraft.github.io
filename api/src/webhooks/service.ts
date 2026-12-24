import crypto from "crypto";
import { config } from "../config.js";
import { logger } from "../logger.js";
import { storage } from "../storage/inMemory.js";
import { hmacSign, generateSecureRandom } from "../utils/crypto.js";
import { resolveAndValidateUrl } from "../utils/ssrf.js";
import { checkIdempotency, storeIdempotency } from "../utils/idempotency.js";
import { webhookQueue } from "./queue.js";
import type {
  Webhook,
  WebhookEventType,
  WebhookEvent,
  WebhookDelivery,
  WebhookPayload,
} from "./types.js";

type RegisterWebhookData = Omit<Webhook, "id" | "createdAt" | "updatedAt" | "failureCount" | "lastTriggeredAt" | "secret"> & { secret?: string };

export class WebhookService {
  private static instance: WebhookService;

  static getInstance(): WebhookService {
    if (!WebhookService.instance) {
      WebhookService.instance = new WebhookService();
    }
    return WebhookService.instance;
  }

  async register(webhookData: RegisterWebhookData): Promise<Webhook> {
    const validation = await resolveAndValidateUrl(webhookData.url);
    if (!validation.valid) {
      throw new Error(`Invalid URL: ${validation.error}`);
    }

    const secret = webhookData.secret ?? generateSecureRandom(32);
    const now = new Date().toISOString();

    const webhook: Webhook = {
      id: crypto.randomUUID(),
      ...webhookData,
      secret,
      enabled: webhookData.enabled ?? true,
      failureCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    await storage.webhooks.create(webhook);
    return webhook;
  }

  async list(userId: string): Promise<Webhook[]> {
    return storage.webhooks.findByUserId(userId);
  }

  async get(id: string, userId: string): Promise<Webhook | null> {
    const webhook = await storage.webhooks.findById(id);
    if (!webhook || webhook.userId !== userId) {
      return null;
    }
    return webhook;
  }

  async update(id: string, userId: string, patch: Partial<Webhook>): Promise<Webhook | null> {
    const webhook = await storage.webhooks.findById(id);
    if (!webhook || webhook.userId !== userId) {
      return null;
    }

    if (patch.url) {
      const validation = await resolveAndValidateUrl(patch.url);
      if (!validation.valid) {
        throw new Error(`Invalid URL: ${validation.error}`);
      }
    }

    const updated = await storage.webhooks.update(id, {
      ...patch,
      updatedAt: new Date().toISOString(),
    });

    return updated;
  }

  async delete(id: string, userId: string): Promise<boolean> {
    const webhook = await storage.webhooks.findById(id);
    if (!webhook || webhook.userId !== userId) {
      return false;
    }
    return storage.webhooks.delete(id);
  }

  async test(id: string, userId: string): Promise<{ success: boolean; responseCode?: number; error?: string }> {
    const webhook = await storage.webhooks.findById(id);
    if (!webhook || webhook.userId !== userId) {
      throw new Error("Webhook not found");
    }

    const testPayload: WebhookPayload = {
      id: crypto.randomUUID(),
      type: "recipe.created" as WebhookEventType,
      timestamp: new Date().toISOString(),
      data: { test: true, message: "This is a test event from BrewCraft API" },
    };

    return this.deliver(webhook, testPayload, 1);
  }

  async triggerEvent(type: WebhookEventType, data: unknown, userId?: string): Promise<void> {
    let webhooks: Webhook[];
    if (userId) {
      const userWebhooks = await storage.webhooks.findByUserId(userId);
      webhooks = userWebhooks.filter((w) => w.enabled && w.events.includes(type));
    } else {
      webhooks = (await storage.webhooks.findAllEnabled()).filter((w) => w.events.includes(type));
    }

    if (webhooks.length === 0) {
      logger.debug({ type }, "No webhooks registered for event type");
      return;
    }

    const event: WebhookEvent = {
      id: crypto.randomUUID(),
      type,
      timestamp: new Date().toISOString(),
      data,
      webhookId: "",
    };

    for (const webhook of webhooks) {
      event.webhookId = webhook.id;
      await this.queueDelivery(webhook, event);
    }
  }

  private async queueDelivery(webhook: Webhook, event: WebhookEvent): Promise<void> {
    const payload: WebhookPayload = {
      id: event.id,
      type: event.type,
      timestamp: event.timestamp,
      data: event.data,
    };

    const payloadString = JSON.stringify(payload);
    const signature = hmacSign(payloadString, webhook.secret);

    const delivery: WebhookDelivery = {
      id: crypto.randomUUID(),
      webhookId: webhook.id,
      eventId: event.id,
      url: webhook.url,
      payload: payloadString,
      signature,
      status: "pending",
      attempt: 1,
      createdAt: new Date().toISOString(),
    };

    await storage.webhookDeliveries.create(delivery);
    webhookQueue.schedule(delivery, webhook);
  }

  async deliver(
    webhook: Webhook,
    payload: WebhookPayload,
    attempt: number
  ): Promise<{ success: boolean; responseCode?: number; error?: string }> {
    const payloadString = JSON.stringify(payload);
    const signature = hmacSign(payloadString, webhook.secret);
    const timestamp = Date.now().toString();
    const idempotencyKey = `${payload.id}-${attempt}`;

    const existing = checkIdempotency(idempotencyKey);
    if (existing) {
      logger.debug({ idempotencyKey }, "Idempotent delivery already processed");
      return { success: true, responseCode: existing.statusCode as number };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    const maxRedirects = 3;

    try {
      let currentUrl = webhook.url;
      let response: Response | null = null;

      for (let hop = 0; hop <= maxRedirects; hop += 1) {
        const validation = await resolveAndValidateUrl(currentUrl);
        if (!validation.valid) {
          return { success: false, error: `Blocked webhook URL: ${validation.error}` };
        }

        response = await fetch(currentUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Webhook-Id": webhook.id,
            "X-Webhook-Event": payload.type,
            "X-Webhook-Signature": signature,
            "X-Webhook-Timestamp": timestamp,
            "X-Idempotency-Key": idempotencyKey,
            "User-Agent": "BrewCraft-Webhooks/1.0",
          },
          body: payloadString,
          signal: controller.signal,
          redirect: "manual",
        });

        if ([301, 302, 303, 307, 308].includes(response.status)) {
          if (hop === maxRedirects) {
            return { success: false, responseCode: response.status, error: "Too many redirects" };
          }
          const location = response.headers.get("location");
          if (!location) {
            return { success: false, responseCode: response.status, error: "Redirect response missing Location header" };
          }
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }

        break;
      }

      if (!response) {
        return { success: false, error: "No response received" };
      }

      const responseBody = await response.text().catch(() => "");

      if (response.ok) {
        storeIdempotency(idempotencyKey, responseBody, response.status);
        return { success: true, responseCode: response.status };
      } else {
        const error = `HTTP ${response.status}: ${responseBody}`;
        return { success: false, responseCode: response.status, error };
      }
    } catch (err) {
      const error = err instanceof Error ? err.message : "Unknown error";
      return { success: false, error };
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async processDelivery(delivery: WebhookDelivery, webhook: Webhook): Promise<void> {
    const payload: WebhookPayload = JSON.parse(delivery.payload);

    const result = await this.deliver(webhook, payload, delivery.attempt);

    if (result.success) {
      await storage.webhookDeliveries.update(delivery.id, {
        status: "success",
        responseCode: result.responseCode,
        responseBody: result.error,
        completedAt: new Date().toISOString(),
      });

      await storage.webhooks.update(webhook.id, {
        lastTriggeredAt: new Date().toISOString(),
        failureCount: 0,
      });
    } else {
      const maxRetries = config.WEBHOOK_MAX_RETRIES;

      if (delivery.attempt >= maxRetries) {
        await storage.webhookDeliveries.update(delivery.id, {
          status: "failed",
          responseCode: result.responseCode,
          responseBody: result.error,
          error: result.error,
          completedAt: new Date().toISOString(),
        });

        const newFailureCount = webhook.failureCount + 1;
        await storage.webhooks.update(webhook.id, {
          failureCount: newFailureCount,
        });

        if (newFailureCount > 10) {
          await storage.webhooks.update(webhook.id, {
            enabled: false,
          });
          logger.warn({ webhookId: webhook.id, failureCount: newFailureCount }, "Webhook auto-disabled due to repeated failures");
        }
      } else {
        await storage.webhookDeliveries.update(delivery.id, {
          status: "retrying",
          responseCode: result.responseCode,
          responseBody: result.error,
          error: result.error,
        });

        webhookQueue.scheduleRetry(delivery, webhook, delivery.attempt + 1);
      }
    }
  }

  async getDeliveries(webhookId: string, userId: string, params: { page: number; limit: number; status?: string }): Promise<{ data: WebhookDelivery[]; pagination: { page: number; limit: number; total: number; totalPages: number } }> {
    const webhook = await storage.webhooks.findById(webhookId);
    if (!webhook || webhook.userId !== userId) {
      throw new Error("Webhook not found");
    }

    return storage.webhookDeliveries.findByWebhookId(webhookId, params);
  }
}

export const webhookService = WebhookService.getInstance();

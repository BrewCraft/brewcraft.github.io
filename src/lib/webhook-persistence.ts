import { useCallback, useEffect, useState } from "react";
import { markLocalMutation } from "./sync-signal";
import type { Webhook, WebhookDelivery, WebhookEvent } from "./api-client";

const WEBHOOKS_KEY = "brewfather-webhooks";
const WEBHOOK_DELIVERIES_KEY = "brewfather-webhook-deliveries";
const WEBHOOK_EVENT = "brewfather-webhooks-change";

function lsRead<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function lsWrite(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value));
  markLocalMutation();
  window.dispatchEvent(new CustomEvent(WEBHOOK_EVENT, { detail: key }));
}

function normalizeWebhook(raw: Partial<Webhook>): Webhook | null {
  if (!raw || typeof raw !== "object" || !raw.id || !raw.name || !raw.url) return null;
  const nowIso = new Date().toISOString();
  return {
    id: String(raw.id),
    name: String(raw.name),
    url: String(raw.url),
    events: Array.isArray(raw.events) ? raw.events : [],
    secret: String(raw.secret || ""),
    enabled: raw.enabled ?? true,
    createdAt: raw.createdAt ?? nowIso,
    updatedAt: raw.updatedAt ?? nowIso,
    consecutiveFailures: typeof raw.consecutiveFailures === "number" ? raw.consecutiveFailures : 0,
    lastDeliveryAt: raw.lastDeliveryAt,
    lastDeliveryStatus: raw.lastDeliveryStatus,
  };
}

export function readWebhooks(): Webhook[] {
  return lsRead<Partial<Webhook>[]>(WEBHOOKS_KEY, [])
    .map(normalizeWebhook)
    .filter((w): w is Webhook => w !== null);
}

export function writeWebhooks(webhooks: Webhook[]) {
  lsWrite(WEBHOOKS_KEY, webhooks);
}

export function upsertWebhook(webhook: Webhook) {
  const all = readWebhooks();
  const idx = all.findIndex((w) => w.id === webhook.id);
  const nowIso = new Date().toISOString();
  const next: Webhook = {
    ...webhook,
    updatedAt: nowIso,
  };
  if (idx >= 0) all[idx] = next;
  else all.push(next);
  writeWebhooks(all);
}

export function removeWebhook(id: string) {
  writeWebhooks(readWebhooks().filter((w) => w.id !== id));
}

function normalizeDelivery(raw: Partial<WebhookDelivery>): WebhookDelivery | null {
  if (!raw || typeof raw !== "object" || !raw.id || !raw.webhookId || !raw.event) return null;
  return {
    id: String(raw.id),
    webhookId: String(raw.webhookId),
    event: raw.event as WebhookEvent,
    timestamp: String(raw.timestamp),
    status: raw.status ?? "pending",
    attempts: typeof raw.attempts === "number" ? raw.attempts : 0,
    httpCode: raw.httpCode,
    error: raw.error,
    responseTimeMs: raw.responseTimeMs,
    payload: raw.payload ?? {},
  };
}

export function readDeliveries(webhookId?: string): WebhookDelivery[] {
  const all = lsRead<Partial<WebhookDelivery>[]>(WEBHOOK_DELIVERIES_KEY, [])
    .map(normalizeDelivery)
    .filter((d): d is WebhookDelivery => d !== null);
  if (webhookId) return all.filter((d) => d.webhookId === webhookId);
  return all;
}

export function writeDeliveries(deliveries: WebhookDelivery[]) {
  lsWrite(WEBHOOK_DELIVERIES_KEY, deliveries.slice(0, 2000));
}

export function appendDelivery(delivery: WebhookDelivery) {
  const current = readDeliveries();
  writeDeliveries([delivery, ...current]);
}

export function getDeliveriesForWebhook(webhookId: string, limit = 50): WebhookDelivery[] {
  return readDeliveries(webhookId).slice(0, limit);
}

export function clearDeliveries(webhookId: string) {
  const all = readDeliveries();
  writeDeliveries(all.filter((d) => d.webhookId !== webhookId));
}

export function useWebhooks() {
  const [webhooks, setWebhooks] = useState<Webhook[]>(() => readWebhooks());

  useEffect(() => {
    const sync = () => setWebhooks(readWebhooks());
    window.addEventListener(WEBHOOK_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(WEBHOOK_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const save = useCallback((next: Webhook[]) => writeWebhooks(next), []);
  return [webhooks, save] as const;
}

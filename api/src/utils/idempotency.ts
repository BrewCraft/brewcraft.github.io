import { logger } from "../logger.js";

interface IdempotencyRecord {
  key: string;
  response: unknown;
  statusCode: number;
  createdAt: number;
  expiresAt: number;
}

const store = new Map<string, IdempotencyRecord>();
const TTL_MS = 24 * 60 * 60 * 1000;

setInterval(() => {
  const now = Date.now();
  for (const [key, record] of store.entries()) {
    if (record.expiresAt < now) {
      store.delete(key);
    }
  }
}, 60 * 60 * 1000);

export function checkIdempotency(key: string): IdempotencyRecord | null {
  const record = store.get(key);
  if (!record) return null;
  if (record.expiresAt < Date.now()) {
    store.delete(key);
    return null;
  }
  return record;
}

export function storeIdempotency(key: string, response: unknown, statusCode: number): void {
  const now = Date.now();
  store.set(key, {
    key,
    response,
    statusCode,
    createdAt: now,
    expiresAt: now + TTL_MS,
  });
  logger.debug({ key }, "Stored idempotency key");
}

export function generateIdempotencyKey(): string {
  return `idem_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

export function extractIdempotencyKey(headers: Record<string, string | undefined>): string | null {
  return headers["idempotency-key"] ?? headers["x-idempotency-key"] ?? null;
}

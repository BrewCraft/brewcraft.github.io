import { readSettings } from "./settings";

export interface Webhook {
  id: string;
  name: string;
  url: string;
  events: WebhookEvent[];
  secret: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  consecutiveFailures: number;
  lastDeliveryAt?: string;
  lastDeliveryStatus?: "success" | "failed" | "pending";
}

export type WebhookEvent =
  | "recipe.created"
  | "recipe.updated"
  | "recipe.deleted"
  | "batch.created"
  | "batch.updated"
  | "batch.completed"
  | "batch.deleted"
  | "inventory.changed"
  | "fermentation.measurement"
  | "fermentation.alert"
  | "timer.started"
  | "timer.paused"
  | "timer.completed";

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  event: WebhookEvent;
  timestamp: string;
  status: "success" | "failed" | "pending";
  attempts: number;
  httpCode?: number;
  error?: string;
  responseTimeMs?: number;
  payload: unknown;
}

export interface Timer {
  id: string;
  name: string;
  durationMs: number;
  startedAt: string | null;
  pausedAt: string | null;
  expectedEndAt?: string | null;
  accumulatedMs: number;
  status: "idle" | "running" | "paused" | "completed" | "cancelled";
  completedAt: string | null;
  updatedAt: string;
  batchId?: string;
  recipeId?: string;
  deviceId?: string;
  deletedAt?: string | null;
}

export interface FirmwareManifest {
  version: string;
  deviceKind: "tilt" | "ispindel" | "rapt";
  deviceIdentifier?: string;
  releaseDate: string;
  changelog: string;
  checksum: string;
  checksumAlgorithm: "sha256";
  size: number;
  downloadUrl: string;
  minHardwareVersion?: string;
  compatibilityNotes?: string;
}

export interface OTAProgress {
  deviceId: string;
  deviceKind: "tilt" | "ispindel" | "rapt";
  status: "idle" | "checking" | "available" | "downloading" | "applying" | "success" | "failed" | "rollback";
  progress: number;
  bytesDownloaded?: number;
  totalBytes?: number;
  error?: string;
  startedAt: string;
  completedAt?: string;
  firmwareVersion?: string;
}

export interface FirmwareListResponse {
  firmwares: FirmwareManifest[];
}

export interface FirmwareCheckResponse {
  currentVersion: string;
  latestVersion?: string;
  updateAvailable: boolean;
  manifest?: FirmwareManifest;
  updateUrl?: string;
}

export interface OTAProgressResponse {
  deviceId: string;
  deviceKind: string;
  status: string;
  progress: number;
  error?: string;
}

export interface TestWebhookRequest {
  event: WebhookEvent;
  payload?: unknown;
}

export interface TestWebhookResponse {
  success: boolean;
  httpCode?: number;
  responseBody?: string;
  signature?: string;
  error?: string;
  responseTimeMs?: number;
}

const EVENT_CATEGORIES: Record<string, { label: string; events: WebhookEvent[] }> = {
  recipes: {
    label: "Receitas",
    events: ["recipe.created", "recipe.updated", "recipe.deleted"],
  },
  batches: {
    label: "Lotes",
    events: ["batch.created", "batch.updated", "batch.completed", "batch.deleted"],
  },
  inventory: {
    label: "Inventário",
    events: ["inventory.changed"],
  },
  fermentation: {
    label: "Fermentação",
    events: ["fermentation.measurement", "fermentation.alert"],
  },
  timers: {
    label: "Temporizadores",
    events: ["timer.started", "timer.paused", "timer.completed"],
  },
};

const EVENT_LABELS: Record<WebhookEvent, string> = {
  "recipe.created": "Receita criada",
  "recipe.updated": "Receita atualizada",
  "recipe.deleted": "Receita excluída",
  "batch.created": "Lote criado",
  "batch.updated": "Lote atualizado",
  "batch.completed": "Lote concluído",
  "batch.deleted": "Lote excluído",
  "inventory.changed": "Inventário alterado",
  "fermentation.measurement": "Medição de fermentação",
  "fermentation.alert": "Alerta de fermentação",
  "timer.started": "Temporizador iniciado",
  "timer.paused": "Temporizador pausado",
  "timer.completed": "Temporizador concluído",
};

function getJwtToken(): string | null {
  const settings = readSettings();
  return settings.apiJwtToken ?? null;
}

async function fetchWithAuth<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getJwtToken();
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(path, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || `HTTP ${response.status}: ${response.statusText}`);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json();
}

export const apiClient = {
  async listWebhooks(): Promise<Webhook[]> {
    return fetchWithAuth<Webhook[]>("/api/webhooks");
  },

  async getWebhook(id: string): Promise<Webhook> {
    return fetchWithAuth<Webhook>(`/api/webhooks/${id}`);
  },

  async createWebhook(data: Omit<Webhook, "id" | "createdAt" | "updatedAt" | "consecutiveFailures" | "lastDeliveryAt" | "lastDeliveryStatus">): Promise<Webhook> {
    return fetchWithAuth<Webhook>("/api/webhooks", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateWebhook(id: string, data: Partial<Webhook>): Promise<Webhook> {
    return fetchWithAuth<Webhook>(`/api/webhooks/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async deleteWebhook(id: string): Promise<void> {
    await fetchWithAuth<void>(`/api/webhooks/${id}`, {
      method: "DELETE",
    });
  },

  async testWebhook(id: string, request: TestWebhookRequest): Promise<TestWebhookResponse> {
    return fetchWithAuth<TestWebhookResponse>(`/api/webhooks/${id}/test`, {
      method: "POST",
      body: JSON.stringify(request),
    });
  },

  async getDeliveries(webhookId: string, limit = 50): Promise<WebhookDelivery[]> {
    return fetchWithAuth<WebhookDelivery[]>(`/api/webhooks/${webhookId}/deliveries?limit=${limit}`);
  },

  async retryFailedDeliveries(webhookId: string): Promise<{ retried: number }> {
    return fetchWithAuth<{ retried: number }>(`/api/webhooks/${webhookId}/retry`, {
      method: "POST",
    });
  },

  async clearDeliveryHistory(webhookId: string): Promise<void> {
    await fetchWithAuth<void>(`/api/webhooks/${webhookId}/deliveries`, {
      method: "DELETE",
    });
  },

  async regenerateSecret(webhookId: string): Promise<{ secret: string }> {
    return fetchWithAuth<{ secret: string }>(`/api/webhooks/${webhookId}/regenerate-secret`, {
      method: "POST",
    });
  },

  async listTimers(params?: { page?: number; limit?: number; batchId?: string; recipeId?: string; deviceId?: string }): Promise<{ data: Timer[]; meta: { page: number; limit: number; total: number } }> {
    const search = new URLSearchParams();
    if (params?.page) search.set("page", String(params.page));
    if (params?.limit) search.set("limit", String(params.limit));
    if (params?.batchId) search.set("batchId", params.batchId);
    if (params?.recipeId) search.set("recipeId", params.recipeId);
    if (params?.deviceId) search.set("deviceId", params.deviceId);
    return fetchWithAuth<{ data: Timer[]; meta: { page: number; limit: number; total: number } }>(`/api/timers?${search.toString()}`);
  },

  async getTimer(id: string): Promise<Timer> {
    return fetchWithAuth<Timer>(`/api/timers/${id}`);
  },

  async createTimer(data: { name: string; durationMs: number; batchId?: string; recipeId?: string; deviceId?: string }): Promise<Timer> {
    return fetchWithAuth<Timer>("/api/timers", {
      method: "POST",
      body: JSON.stringify(data),
    });
  },

  async updateTimer(id: string, data: Partial<Timer>): Promise<Timer> {
    return fetchWithAuth<Timer>(`/api/timers/${id}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    });
  },

  async deleteTimer(id: string): Promise<void> {
    await fetchWithAuth<void>(`/api/timers/${id}`, {
      method: "DELETE",
    });
  },

  async startTimer(id: string): Promise<Timer> {
    return fetchWithAuth<Timer>(`/api/timers/${id}/start`, { method: "POST" });
  },

  async pauseTimer(id: string): Promise<Timer> {
    return fetchWithAuth<Timer>(`/api/timers/${id}/pause`, { method: "POST" });
  },

  async completeTimer(id: string): Promise<Timer> {
    return fetchWithAuth<Timer>(`/api/timers/${id}/complete`, { method: "POST" });
  },

  async resetTimer(id: string): Promise<Timer> {
    return fetchWithAuth<Timer>(`/api/timers/${id}/reset`, { method: "POST" });
  },

  async listFirmware(deviceKind?: "tilt" | "ispindel" | "rapt"): Promise<FirmwareListResponse> {
    const params = deviceKind ? `?kind=${deviceKind}` : "";
    return fetchWithAuth<FirmwareListResponse>(`/api/firmware/list${params}`);
  },

  async checkFirmwareUpdate(deviceKind: "tilt" | "ispindel" | "rapt", deviceId: string): Promise<FirmwareCheckResponse> {
    return fetchWithAuth<FirmwareCheckResponse>(`/api/firmware/check/${deviceKind}/${deviceId}`);
  },

  async getFirmwareManifest(deviceKind: "tilt" | "ispindel" | "rapt", deviceId: string, version: string): Promise<FirmwareManifest> {
    return fetchWithAuth<FirmwareManifest>(`/api/firmware/manifest/${deviceKind}/${deviceId}/${version}`);
  },

  async triggerFirmwareUpdate(deviceKind: "tilt" | "ispindel" | "rapt", deviceId: string): Promise<OTAProgressResponse> {
    return fetchWithAuth<OTAProgressResponse>(`/api/firmware/trigger/${deviceKind}/${deviceId}`, {
      method: "POST",
    });
  },

  async getOTAProgress(deviceKind: "tilt" | "ispindel" | "rapt", deviceId: string): Promise<OTAProgressResponse> {
    return fetchWithAuth<OTAProgressResponse>(`/api/firmware/progress/${deviceKind}/${deviceId}`);
  },

  async uploadFirmware(formData: FormData): Promise<{ success: boolean; version?: string; error?: string }> {
    const token = getJwtToken();
    const res = await fetch(`/api/firmware/upload`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: formData,
    });
    if (!res.ok) {
      const error = await res.json().catch(() => ({ error: "Upload failed" }));
      throw new Error(error.error || "Upload failed");
    }
    return res.json();
  },
};

export function getEventCategories() {
  return EVENT_CATEGORIES;
}

export function getEventLabel(event: WebhookEvent): string {
  return EVENT_LABELS[event] || event;
}

export function getAllEvents(): WebhookEvent[] {
  return Object.values(EVENT_CATEGORIES).flatMap((cat) => cat.events);
}

export function validateUrl(url: string): { valid: boolean; error?: string } {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return { valid: false, error: "URL deve usar HTTP ou HTTPS" };
    }
    if (parsed.protocol === "http:" && !parsed.hostname.includes("localhost") && !parsed.hostname.includes("127.0.0.1")) {
      return { valid: false, error: "Prefira HTTPS para URLs não locais" };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: "URL inválida" };
  }
}

export function generateSecret(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function generateId(): string {
  return crypto.randomUUID?.() ?? Math.random().toString(36).slice(2, 10);
}

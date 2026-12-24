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

export type OrganizationRole = "owner" | "admin" | "member" | "viewer";

export interface Organization {
  id: string;
  name: string;
  description?: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  memberCount?: number;
  userRole?: OrganizationRole;
}

export interface OrganizationMember {
  id: string;
  organizationId: string;
  userId: string;
  email: string;
  name: string;
  role: OrganizationRole;
  status: "pending" | "active";
  invitedBy: string;
  invitedAt: string;
  acceptedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrganizationInvitation {
  id: string;
  organizationId: string;
  organizationName: string;
  organizationDescription?: string;
  email: string;
  role: OrganizationRole;
  invitedBy: string;
  invitedByName: string;
  invitedAt: string;
  status: "pending" | "accepted" | "declined";
}

export interface CreateOrganizationRequest {
  name: string;
  description?: string;
}

export interface UpdateOrganizationRequest {
  name?: string;
  description?: string;
}

export interface InviteMemberRequest {
  email: string;
  role: OrganizationRole;
}

export interface UpdateMemberRoleRequest {
  role: OrganizationRole;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// Sharing types
export type ShareType = "recipe" | "batch";
export type ShareStatus = "active" | "expired" | "revoked";

export interface ShareLink {
  id: string;
  type: ShareType;
  targetId: string;
  targetTitle: string;
  token: string;
  shortToken: string;
  password?: string;
  allowComments: boolean;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
  status: ShareStatus;
  viewCount: number;
  revokedAt?: string;
}

export interface ShareComment {
  id: string;
  shareId: string;
  authorName: string;
  authorEmail?: string;
  text: string;
  createdAt: string;
}

export interface CreateShareLinkRequest {
  type: ShareType;
  targetId: string;
  expiresIn?: "never" | "1d" | "7d" | "30d" | "custom";
  customExpiresAt?: string;
  password?: string;
  allowComments: boolean;
}

export interface UpdateShareLinkRequest {
  expiresAt?: string;
  password?: string | null;
  allowComments?: boolean;
  status?: ShareStatus;
}

export interface ShareAccessResponse {
  share: ShareLink;
  target: Recipe | Batch;
  comments: ShareComment[];
  requiresPassword: boolean;
}

export interface Recipe {
  id: string; name: string; styleCode: string; author: string; notes: string;
  equipment: Equipment; mashSteps: MashStep[]; fermentationTempC: number; fermentationDays: number;
  waterProfileId?: string; equipmentProfileId?: string; mashProfileId?: string; fermentationProfileId?: string;
  fermentables: RecipeFermentable[]; hops: RecipeHop[]; yeasts: RecipeYeast[]; miscs: RecipeMisc[];
  favorite?: boolean; createdAt: string; updatedAt: string;
  version?: string;
  versionNote?: string;
  versionHistory?: RecipeVersion[];
}

export interface Batch {
  id: string; number: number; name: string; recipeId: string; recipe: Recipe; status: BatchStatus;
  brewDate: string; measuredOg?: number; measuredFg?: number; measuredVolumeL?: number;
  measurements: Measurement[]; notes: string; inventoryDeducted: boolean; createdAt: string;
  additionalMeasurements?: Record<string, number>;
}

export interface Equipment {
  batchL: number; boilMinutes: number; evaporationLh: number; trubLossL: number; fermenterLossL: number; efficiency: number;
}

export interface MashStep { name: string; tempC: number; minutes: number }

export interface RecipeFermentable { id: string; name: string; kg: number; potential: number; color: number; type: string; price: number }
export interface RecipeHop { id: string; name: string; grams: number; alpha: number; minutes: number; use: "fervura" | "whirlpool" | "dryhop" | "primeiro_mosto"; price: number; dryHopDay?: number }
export interface RecipeYeast { id: string; name: string; attenuation: number; packs: number; price: number }
export interface RecipeMisc { id: string; name: string; amount: number; unit: string; use: string; price: number }
export interface RecipeVersion {
  version: string;
  note: string;
  createdAt: string;
  snapshot: Omit<Recipe, "versionHistory">;
}

export type BatchStatus = "planejamento" | "brassagem" | "fermentacao" | "condicionamento" | "concluido";

export interface Measurement {
  id: string;
  date: string;
  sg: number;
  tempC?: number;
  note?: string;
  source?: "automatic" | "manual";
  deviceId?: string;
  deviceKind?: "tilt" | "ispindel" | "rapt" | "manual";
  angle?: number;
  batteryV?: number;
  rssi?: number;
  valid?: boolean;
  invalidReason?: string;
}

const EVENT_CATEGORIES: Record<string, { label: string; events: WebhookEvent[] }> = {
  recipes: { label: "Receitas", events: ["recipe.created", "recipe.updated", "recipe.deleted"] },
  batches: { label: "Lotes", events: ["batch.created", "batch.updated", "batch.completed", "batch.deleted"] },
  inventory: { label: "Inventário", events: ["inventory.changed"] },
  fermentation: { label: "Fermentação", events: ["fermentation.measurement", "fermentation.alert"] },
  timers: { label: "Temporizadores", events: ["timer.started", "timer.paused", "timer.completed"] },
};

const EVENT_LABELS: Record<WebhookEvent, string> = {
  "recipe.created": "Receita criada", "recipe.updated": "Receita atualizada", "recipe.deleted": "Receita excluída",
  "batch.created": "Lote criado", "batch.updated": "Lote atualizado", "batch.completed": "Lote concluído", "batch.deleted": "Lote excluído",
  "inventory.changed": "Inventário alterado",
  "fermentation.measurement": "Medição de fermentação", "fermentation.alert": "Alerta de fermentação",
  "timer.started": "Temporizador iniciado", "timer.paused": "Temporizador pausado", "timer.completed": "Temporizador concluído",
};

function getJwtToken(): string | null {
  const settings = readSettings();
  return settings.apiJwtToken ?? null;
}

async function fetchWithAuth<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getJwtToken();
  const headers = new Headers(options.headers);
  headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(path, { ...options, headers });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.message || `HTTP ${response.status}: ${response.statusText}`);
  }

  if (response.status === 204) return undefined as T;
  return response.json();
}

export const apiClient = {
  async listWebhooks(): Promise<Webhook[]> { return fetchWithAuth<Webhook[]>("/api/webhooks"); },
  async getWebhook(id: string): Promise<Webhook> { return fetchWithAuth<Webhook>(`/api/webhooks/${encodeURIComponent(id)}`); },
  async createWebhook(data: Omit<Webhook, "id" | "createdAt" | "updatedAt" | "consecutiveFailures" | "lastDeliveryAt" | "lastDeliveryStatus">): Promise<Webhook> {
    return fetchWithAuth<Webhook>("/api/webhooks", { method: "POST", body: JSON.stringify(data) });
  },
  async updateWebhook(id: string, data: Partial<Webhook>): Promise<Webhook> {
    return fetchWithAuth<Webhook>(`/api/webhooks/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
  },
  async deleteWebhook(id: string): Promise<void> { await fetchWithAuth<void>(`/api/webhooks/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  async testWebhook(id: string, request: TestWebhookRequest): Promise<TestWebhookResponse> {
    return fetchWithAuth<TestWebhookResponse>(`/api/webhooks/${encodeURIComponent(id)}/test`, { method: "POST", body: JSON.stringify(request) });
  },
  async getDeliveries(webhookId: string, limit = 50): Promise<WebhookDelivery[]> {
    return fetchWithAuth<WebhookDelivery[]>(`/api/webhooks/${encodeURIComponent(webhookId)}/deliveries?limit=${limit}`);
  },
  async retryFailedDeliveries(webhookId: string): Promise<{ retried: number }> {
    return fetchWithAuth<{ retried: number }>(`/api/webhooks/${encodeURIComponent(webhookId)}/retry`, { method: "POST" });
  },
  async clearDeliveryHistory(webhookId: string): Promise<void> {
    await fetchWithAuth<void>(`/api/webhooks/${encodeURIComponent(webhookId)}/deliveries`, { method: "DELETE" });
  },
  async regenerateSecret(webhookId: string): Promise<{ secret: string }> {
    return fetchWithAuth<{ secret: string }>(`/api/webhooks/${encodeURIComponent(webhookId)}/regenerate-secret`, { method: "POST" });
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
  async getTimer(id: string): Promise<Timer> { return fetchWithAuth<Timer>(`/api/timers/${encodeURIComponent(id)}`); },
  async createTimer(data: { name: string; durationMs: number; batchId?: string; recipeId?: string; deviceId?: string }): Promise<Timer> {
    return fetchWithAuth<Timer>("/api/timers", { method: "POST", body: JSON.stringify(data) });
  },
  async updateTimer(id: string, data: Partial<Timer>): Promise<Timer> {
    return fetchWithAuth<Timer>(`/api/timers/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
  },
  async deleteTimer(id: string): Promise<void> { await fetchWithAuth<void>(`/api/timers/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  async startTimer(id: string): Promise<Timer> { return fetchWithAuth<Timer>(`/api/timers/${encodeURIComponent(id)}/start`, { method: "POST" }); },
  async pauseTimer(id: string): Promise<Timer> { return fetchWithAuth<Timer>(`/api/timers/${encodeURIComponent(id)}/pause`, { method: "POST" }); },
  async completeTimer(id: string): Promise<Timer> { return fetchWithAuth<Timer>(`/api/timers/${encodeURIComponent(id)}/complete`, { method: "POST" }); },
  async resetTimer(id: string): Promise<Timer> { return fetchWithAuth<Timer>(`/api/timers/${encodeURIComponent(id)}/reset`, { method: "POST" }); },

  async listFirmware(deviceKind?: "tilt" | "ispindel" | "rapt"): Promise<FirmwareListResponse> {
    const params = deviceKind ? `?kind=${deviceKind}` : "";
    return fetchWithAuth<FirmwareListResponse>(`/api/firmware/list${params}`);
  },
  async checkFirmwareUpdate(deviceKind: "tilt" | "ispindel" | "rapt", deviceId: string): Promise<FirmwareCheckResponse> {
    return fetchWithAuth<FirmwareCheckResponse>(`/api/firmware/check/${deviceKind}/${encodeURIComponent(deviceId)}`);
  },
  async getFirmwareManifest(deviceKind: "tilt" | "ispindel" | "rapt", deviceId: string, version: string): Promise<FirmwareManifest> {
    return fetchWithAuth<FirmwareManifest>(`/api/firmware/manifest/${deviceKind}/${encodeURIComponent(deviceId)}/${encodeURIComponent(version)}`);
  },
  async triggerFirmwareUpdate(deviceKind: "tilt" | "ispindel" | "rapt", deviceId: string): Promise<OTAProgressResponse> {
    return fetchWithAuth<OTAProgressResponse>(`/api/firmware/trigger/${deviceKind}/${encodeURIComponent(deviceId)}`, { method: "POST" });
  },
  async getOTAProgress(deviceKind: "tilt" | "ispindel" | "rapt", deviceId: string): Promise<OTAProgressResponse> {
    return fetchWithAuth<OTAProgressResponse>(`/api/firmware/progress/${deviceKind}/${encodeURIComponent(deviceId)}`);
  },
  async uploadFirmware(formData: FormData): Promise<{ success: boolean; version?: string; error?: string }> {
    const token = getJwtToken();
    const res = await fetch(`/api/firmware/upload`, { method: "POST", headers: token ? { Authorization: `Bearer ${token}` } : {}, body: formData });
    if (!res.ok) { const error = await res.json().catch(() => ({ error: "Upload failed" })); throw new Error(error.error || "Upload failed"); }
    return res.json();
  },

  // Organization methods
  async listOrganizations(): Promise<PaginatedResponse<Organization>> { return fetchWithAuth<PaginatedResponse<Organization>>("/api/organizations"); },
  async getOrganization(id: string): Promise<Organization & { members: OrganizationMember[] }> { return fetchWithAuth<Organization & { members: OrganizationMember[] }>(`/api/organizations/${encodeURIComponent(id)}`); },
  async createOrganization(data: CreateOrganizationRequest): Promise<PaginatedResponse<Organization>> { return fetchWithAuth<PaginatedResponse<Organization>>("/api/organizations", { method: "POST", body: JSON.stringify(data) }); },
  async updateOrganization(id: string, data: UpdateOrganizationRequest): Promise<Organization> { return fetchWithAuth<Organization>(`/api/organizations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) }); },
  async deleteOrganization(id: string): Promise<void> { await fetchWithAuth<void>(`/api/organizations/${encodeURIComponent(id)}`, { method: "DELETE" }); },
  async listOrganizationMembers(organizationId: string): Promise<OrganizationMember[]> { return fetchWithAuth<OrganizationMember[]>(`/api/organizations/${organizationId}/members`); },
  async inviteMember(organizationId: string, data: InviteMemberRequest): Promise<OrganizationMember> { return fetchWithAuth<OrganizationMember>(`/api/organizations/${organizationId}/members`, { method: "POST", body: JSON.stringify(data) }); },
  async updateMemberRole(organizationId: string, userId: string, data: UpdateMemberRoleRequest): Promise<OrganizationMember> { return fetchWithAuth<OrganizationMember>(`/api/organizations/${organizationId}/members/${userId}`, { method: "PATCH", body: JSON.stringify(data) }); },
  async removeMember(organizationId: string, userId: string): Promise<void> { await fetchWithAuth<void>(`/api/organizations/${organizationId}/members/${userId}`, { method: "DELETE" }); },
  async acceptInvitation(organizationId: string): Promise<OrganizationMember> { return fetchWithAuth<OrganizationMember>(`/api/organizations/${organizationId}/members/accept`, { method: "POST" }); },
  async declineInvitation(organizationId: string): Promise<void> { await fetchWithAuth<void>(`/api/organizations/${organizationId}/members/decline`, { method: "POST" }); },
  async listPendingInvitations(): Promise<OrganizationInvitation[]> { return fetchWithAuth<OrganizationInvitation[]>("/api/organizations/invitations/pending"); },
  async resendInvitation(organizationId: string, userId: string): Promise<OrganizationMember> { return fetchWithAuth<OrganizationMember>(`/api/organizations/${organizationId}/members/${userId}/resend`, { method: "POST" }); },
  async cancelInvitation(organizationId: string, userId: string): Promise<void> { await fetchWithAuth<void>(`/api/organizations/${organizationId}/members/${userId}/cancel`, { method: "DELETE" }); },
  async transferOwnership(organizationId: string, targetUserId: string): Promise<Organization> { return fetchWithAuth<Organization>(`/api/organizations/${organizationId}/transfer`, { method: "POST", body: JSON.stringify({ targetUserId }) }); },

  // Sharing methods
  async listShareLinks(params?: { type?: ShareType; status?: ShareStatus; page?: number; limit?: number }): Promise<{ data: ShareLink[]; meta: { page: number; limit: number; total: number } }> {
    const search = new URLSearchParams();
    if (params?.type) search.set("type", params.type);
    if (params?.status) search.set("status", params.status);
    if (params?.page) search.set("page", String(params.page));
    if (params?.limit) search.set("limit", String(params.limit));
    return fetchWithAuth<{ data: ShareLink[]; meta: { page: number; limit: number; total: number } }>(`/api/shares?${search.toString()}`);
  },

  async getShareLink(id: string): Promise<ShareLink> { return fetchWithAuth<ShareLink>(`/api/shares/${encodeURIComponent(id)}`); },

  async createShareLink(data: CreateShareLinkRequest): Promise<ShareLink> {
    return fetchWithAuth<ShareLink>("/api/shares", { method: "POST", body: JSON.stringify(data) });
  },

  async updateShareLink(id: string, data: UpdateShareLinkRequest): Promise<ShareLink> {
    return fetchWithAuth<ShareLink>(`/api/shares/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(data) });
  },

  async deleteShareLink(id: string): Promise<void> { await fetchWithAuth<void>(`/api/shares/${encodeURIComponent(id)}`, { method: "DELETE" }); },

  async revokeShareLink(id: string): Promise<ShareLink> { return fetchWithAuth<ShareLink>(`/api/shares/${id}/revoke`, { method: "POST" }); },

  async getShareAccess(token: string, password?: string): Promise<ShareAccessResponse> {
    return fetchWithAuth<ShareAccessResponse>(`/api/shares/access/${encodeURIComponent(token)}`, {
      method: "POST",
      body: JSON.stringify(password ? { password } : {}),
    });
  },

  async addShareComment(shareId: string, text: string): Promise<ShareComment> {
    return fetchWithAuth<ShareComment>(`/api/shares/${encodeURIComponent(shareId)}/comments`, { method: "POST", body: JSON.stringify({ text }) });
  },

  async listShareComments(shareId: string): Promise<ShareComment[]> {
    return fetchWithAuth<ShareComment[]>(`/api/shares/${encodeURIComponent(shareId)}/comments`);
  },

  async copySharedRecipe(token: string): Promise<Recipe> {
    return fetchWithAuth<Recipe>(`/api/shares/access/${encodeURIComponent(token)}/copy`, { method: "POST" });
  },

  async copySharedBatch(token: string): Promise<Batch> {
    return fetchWithAuth<Batch>(`/api/shares/access/${encodeURIComponent(token)}/copy`, { method: "POST" });
  },
};

export function getEventCategories() { return EVENT_CATEGORIES; }
export function getEventLabel(event: WebhookEvent): string { return EVENT_LABELS[event] || event; }
export function getAllEvents(): WebhookEvent[] { return Object.values(EVENT_CATEGORIES).flatMap((cat) => cat.events); }
export function validateUrl(url: string): { valid: boolean; error?: string } {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return { valid: false, error: "URL deve usar HTTP ou HTTPS" };
    if (parsed.username || parsed.password) return { valid: false, error: "URL não deve conter credenciais" };
    if (parsed.protocol === "http:") {
      const host = parsed.hostname;
      const isLocal = host === "localhost" || host === "127.0.0.1" || host === "::1";
      if (!isLocal) return { valid: false, error: "Prefira HTTPS para URLs não locais" };
    }
    return { valid: true };
  } catch { return { valid: false, error: "URL inválida" }; }
}
export function generateSecret(): string { const array = new Uint8Array(32); crypto.getRandomValues(array); return Array.from(array, (byte) => byte.toString(16).padStart(2, "0")).join(""); }
export function generateId(): string { return crypto.randomUUID?.() ?? Math.random().toString(36).slice(2, 10); }
export function getRoleBadgeConfig(role: OrganizationRole) {
  switch (role) {
    case "owner": return { label: "Owner", icon: "crown", variant: "default" as const, color: "text-amber-600 dark:text-amber-400" };
    case "admin": return { label: "Admin", icon: "shield", variant: "secondary" as const, color: "text-blue-600 dark:text-blue-400" };
    case "member": return { label: "Membro", icon: "user", variant: "outline" as const, color: "text-emerald-600 dark:text-emerald-400" };
    case "viewer": return { label: "Visualizador", icon: "eye", variant: "outline" as const, color: "text-muted-foreground" };
  }
}

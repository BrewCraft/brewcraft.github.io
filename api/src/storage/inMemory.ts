import { v4 as uuidv4 } from "uuid";
import {
  User,
  Recipe,
  Batch,
  InventoryItem,
  WaterProfile,
  EquipmentProfile,
  MashProfile,
  FermentationProfile,
  StyleProfile,
  Webhook,
  WebhookDelivery,
  BJCPStyle,
  RecipeVersion,
  BatchMeasurement,
  Timer,
  PaginationParams,
  PaginatedResponse,
  WebhookEventType,
  Organization,
  OrganizationMember,
  ShareLink,
  Comment,
} from "../types.js";
import { StorageAdapter } from "./index.js";

function paginate<T>(items: T[], params: PaginationParams): PaginatedResponse<T> {
  const page = Math.max(1, params.page);
  const limit = Math.min(100, Math.max(1, params.limit));
  const start = (page - 1) * limit;
  const end = start + limit;
  const data = items.slice(start, end);
  return {
    data,
    pagination: {
      page,
      limit,
      total: items.length,
      totalPages: Math.ceil(items.length / limit),
    },
  };
}

function sortItems<T>(items: T[], params: PaginationParams): T[] {
  if (!params.sortBy) return items;
  const order = params.sortOrder === "desc" ? -1 : 1;
  return [...items].sort((a, b) => {
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const aVal = aObj[params.sortBy!];
    const bVal = bObj[params.sortBy!];
    if (aVal === undefined && bVal === undefined) return 0;
    if (aVal === undefined || aVal === null) return 1 * order;
    if (bVal === undefined || bVal === null) return -1 * order;
    if (aVal < bVal) return -1 * order;
    if (aVal > bVal) return 1 * order;
    return 0;
  });
}

export class InMemoryStorage implements StorageAdapter {
  public usersMap = new Map<string, User>();
  public recipesMap = new Map<string, Recipe>();
  public batchesMap = new Map<string, Batch>();
  public recipeVersionsMap = new Map<string, RecipeVersion[]>();
  public batchMeasurementsMap = new Map<string, BatchMeasurement>();
  public inventoryMap = new Map<string, InventoryItem>();
  public waterProfilesMap = new Map<string, WaterProfile>();
  public equipmentProfilesMap = new Map<string, EquipmentProfile>();
  public mashProfilesMap = new Map<string, MashProfile>();
  public fermentationProfilesMap = new Map<string, FermentationProfile>();
  public styleProfilesMap = new Map<string, StyleProfile>();
  public webhooksMap = new Map<string, Webhook>();
  public webhookDeliveriesMap = new Map<string, WebhookDelivery>();
  public stylesMap = new Map<string, BJCPStyle>();
  public timersMap = new Map<string, Timer>();
  public organizationsMap = new Map<string, Organization>();
  public organizationMembersMap = new Map<string, OrganizationMember>();
  public shareLinksMap = new Map<string, ShareLink>();
  public commentsMap = new Map<string, Comment>();

  users = {
    create: async (user: User): Promise<User> => {
      this.usersMap.set(user.id, user);
      return user;
    },
    findById: async (id: string): Promise<User | null> => this.usersMap.get(id) ?? null,
    findByEmail: async (email: string): Promise<User | null> =>
      Array.from(this.usersMap.values()).find((u) => u.email === email) ?? null,
    update: async (id: string, data: Partial<User>): Promise<User | null> => {
      const user = this.usersMap.get(id);
      if (!user) return null;
      const updated = { ...user, ...data, updatedAt: new Date().toISOString() };
      this.usersMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.usersMap.delete(id),
  };

  recipes = {
    create: async (recipe: Recipe): Promise<Recipe> => {
      this.recipesMap.set(recipe.id, recipe);
      return recipe;
    },
    findById: async (id: string): Promise<Recipe | null> => this.recipesMap.get(id) ?? null,
    findByUserId: async (userId: string, params: PaginationParams): Promise<PaginatedResponse<Recipe>> => {
      const items = Array.from(this.recipesMap.values())
        .filter((r) => r.userId === userId)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      return paginate(sortItems(items, params), params);
    },
    findPublic: async (params: PaginationParams): Promise<PaginatedResponse<Recipe>> => {
      const items = Array.from(this.recipesMap.values())
        .filter((r) => r.isPublic)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      return paginate(sortItems(items, params), params);
    },
    update: async (id: string, data: Partial<Recipe>): Promise<Recipe | null> => {
      const recipe = this.recipesMap.get(id);
      if (!recipe) return null;
      const updated = { ...recipe, ...data, updatedAt: new Date().toISOString() };
      this.recipesMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.recipesMap.delete(id),
  };

  recipeVersions = {
    create: async (version: RecipeVersion): Promise<RecipeVersion> => {
      const versions = this.recipeVersionsMap.get(version.recipeId) ?? [];
      versions.push(version);
      this.recipeVersionsMap.set(version.recipeId, versions);
      return version;
    },
    findById: async (id: string): Promise<RecipeVersion | null> => {
      for (const versions of this.recipeVersionsMap.values()) {
        const found = versions.find((v) => v.id === id);
        if (found) return found;
      }
      return null;
    },
    findByRecipeId: async (recipeId: string, params: PaginationParams): Promise<PaginatedResponse<RecipeVersion>> => {
      const items = (this.recipeVersionsMap.get(recipeId) ?? [])
        .sort((a, b) => b.version - a.version);
      return paginate(sortItems(items, params), params);
    },
    restore: async (recipeId: string, versionNumber: number): Promise<Recipe | null> => {
      const versions = this.recipeVersionsMap.get(recipeId) ?? [];
      const version = versions.find((v) => v.version === versionNumber);
      if (!version) return null;
      const recipe = { ...version.recipe, updatedAt: new Date().toISOString() };
      this.recipesMap.set(recipe.id, recipe);
      return recipe;
    },
  };

  batches = {
    create: async (batch: Batch): Promise<Batch> => {
      this.batchesMap.set(batch.id, batch);
      return batch;
    },
    findById: async (id: string): Promise<Batch | null> => this.batchesMap.get(id) ?? null,
    findByUserId: async (userId: string, params: PaginationParams): Promise<PaginatedResponse<Batch>> => {
      const items = Array.from(this.batchesMap.values())
        .filter((b) => b.userId === userId)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      return paginate(sortItems(items, params), params);
    },
    findByRecipeId: async (recipeId: string): Promise<Batch[]> =>
      Array.from(this.batchesMap.values()).filter((b) => b.recipeId === recipeId),
    update: async (id: string, data: Partial<Batch>): Promise<Batch | null> => {
      const batch = this.batchesMap.get(id);
      if (!batch) return null;
      const updated = { ...batch, ...data, updatedAt: new Date().toISOString() };
      this.batchesMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.batchesMap.delete(id),
    addFermentationLog: async (batchId: string, log: Batch["fermentationLog"][0]): Promise<Batch | null> => {
      const batch = this.batchesMap.get(batchId);
      if (!batch) return null;
      const updated = {
        ...batch,
        fermentationLog: [...batch.fermentationLog, log],
        updatedAt: new Date().toISOString(),
      };
      this.batchesMap.set(batchId, updated);
      return updated;
    },
  };

  batchMeasurements = {
    add: async (batchId: string, measurement: BatchMeasurement): Promise<BatchMeasurement> => {
      const key = `${batchId}:${measurement.id}`;
      this.batchMeasurementsMap.set(key, measurement);
      return measurement;
    },
    findById: async (id: string): Promise<BatchMeasurement | null> => {
      for (const [key, value] of this.batchMeasurementsMap.entries()) {
        if (key.endsWith(`:${id}`)) return value;
      }
      return null;
    },
    findByBatchId: async (batchId: string, params: PaginationParams): Promise<PaginatedResponse<BatchMeasurement>> => {
      const prefix = `${batchId}:`;
      const items = Array.from(this.batchMeasurementsMap.entries())
        .filter(([key]) => key.startsWith(prefix))
        .map(([, value]) => value)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      return paginate(sortItems(items, params), params);
    },
    update: async (id: string, data: Partial<BatchMeasurement>): Promise<BatchMeasurement | null> => {
      for (const [key, value] of this.batchMeasurementsMap.entries()) {
        if (key.endsWith(`:${id}`)) {
          const updated = { ...value, ...data };
          this.batchMeasurementsMap.set(key, updated);
          return updated;
        }
      }
      return null;
    },
    delete: async (id: string): Promise<boolean> => {
      for (const [key, value] of this.batchMeasurementsMap.entries()) {
        if (key.endsWith(`:${id}`)) {
          return this.batchMeasurementsMap.delete(key);
        }
      }
      return false;
    },
  };

  inventory = {
    create: async (item: InventoryItem): Promise<InventoryItem> => {
      this.inventoryMap.set(item.id, item);
      return item;
    },
    findById: async (id: string): Promise<InventoryItem | null> => this.inventoryMap.get(id) ?? null,
    findByUserId: async (userId: string, params: PaginationParams): Promise<PaginatedResponse<InventoryItem>> => {
      const items = Array.from(this.inventoryMap.values())
        .filter((i) => i.userId === userId)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      return paginate(sortItems(items, params), params);
    },
    findLowStock: async (userId: string, threshold = 10): Promise<InventoryItem[]> =>
      Array.from(this.inventoryMap.values()).filter((i) => i.userId === userId && i.amount < threshold),
    update: async (id: string, data: Partial<InventoryItem>): Promise<InventoryItem | null> => {
      const item = this.inventoryMap.get(id);
      if (!item) return null;
      const updated = { ...item, ...data, updatedAt: new Date().toISOString() };
      this.inventoryMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.inventoryMap.delete(id),
    adjustAmount: async (id: string, delta: number): Promise<InventoryItem | null> => {
      const item = this.inventoryMap.get(id);
      if (!item) return null;
      const updated = { ...item, amount: Math.max(0, item.amount + delta), updatedAt: new Date().toISOString() };
      this.inventoryMap.set(id, updated);
      return updated;
    },
  };

  waterProfiles = {
    create: async (profile: WaterProfile): Promise<WaterProfile> => {
      this.waterProfilesMap.set(profile.id, profile);
      return profile;
    },
    findById: async (id: string): Promise<WaterProfile | null> => this.waterProfilesMap.get(id) ?? null,
    findByUserId: async (userId: string): Promise<WaterProfile[]> =>
      Array.from(this.waterProfilesMap.values()).filter((p) => p.userId === userId),
    findDefault: async (userId: string): Promise<WaterProfile | null> =>
      Array.from(this.waterProfilesMap.values()).find((p) => p.userId === userId && p.isDefault) ?? null,
    update: async (id: string, data: Partial<WaterProfile>): Promise<WaterProfile | null> => {
      const profile = this.waterProfilesMap.get(id);
      if (!profile) return null;
      const updated = { ...profile, ...data, updatedAt: new Date().toISOString() };
      this.waterProfilesMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.waterProfilesMap.delete(id),
    setDefault: async (userId: string, id: string): Promise<void> => {
      for (const [key, profile] of this.waterProfilesMap.entries()) {
        if (profile.userId === userId) {
          this.waterProfilesMap.set(key, { ...profile, isDefault: profile.id === id });
        }
      }
    },
  };

  equipmentProfiles = {
    create: async (profile: EquipmentProfile): Promise<EquipmentProfile> => {
      this.equipmentProfilesMap.set(profile.id, profile);
      return profile;
    },
    findById: async (id: string): Promise<EquipmentProfile | null> => this.equipmentProfilesMap.get(id) ?? null,
    findByUserId: async (userId: string): Promise<EquipmentProfile[]> =>
      Array.from(this.equipmentProfilesMap.values()).filter((p) => p.userId === userId),
    findDefault: async (userId: string): Promise<EquipmentProfile | null> =>
      Array.from(this.equipmentProfilesMap.values()).find((p) => p.userId === userId && p.isDefault) ?? null,
    update: async (id: string, data: Partial<EquipmentProfile>): Promise<EquipmentProfile | null> => {
      const profile = this.equipmentProfilesMap.get(id);
      if (!profile) return null;
      const updated = { ...profile, ...data, updatedAt: new Date().toISOString() };
      this.equipmentProfilesMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.equipmentProfilesMap.delete(id),
    setDefault: async (userId: string, id: string): Promise<void> => {
      for (const [key, profile] of this.equipmentProfilesMap.entries()) {
        if (profile.userId === userId) {
          this.equipmentProfilesMap.set(key, { ...profile, isDefault: profile.id === id });
        }
      }
    },
  };

  mashProfiles = {
    create: async (profile: MashProfile): Promise<MashProfile> => {
      this.mashProfilesMap.set(profile.id, profile);
      return profile;
    },
    findById: async (id: string): Promise<MashProfile | null> => this.mashProfilesMap.get(id) ?? null,
    findByUserId: async (userId: string): Promise<MashProfile[]> =>
      Array.from(this.mashProfilesMap.values()).filter((p) => p.userId === userId),
    findDefault: async (userId: string): Promise<MashProfile | null> =>
      Array.from(this.mashProfilesMap.values()).find((p) => p.userId === userId && p.isDefault) ?? null,
    update: async (id: string, data: Partial<MashProfile>): Promise<MashProfile | null> => {
      const profile = this.mashProfilesMap.get(id);
      if (!profile) return null;
      const updated = { ...profile, ...data, updatedAt: new Date().toISOString() };
      this.mashProfilesMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.mashProfilesMap.delete(id),
    setDefault: async (userId: string, id: string): Promise<void> => {
      for (const [key, profile] of this.mashProfilesMap.entries()) {
        if (profile.userId === userId) {
          this.mashProfilesMap.set(key, { ...profile, isDefault: profile.id === id });
        }
      }
    },
  };

  fermentationProfiles = {
    create: async (profile: FermentationProfile): Promise<FermentationProfile> => {
      this.fermentationProfilesMap.set(profile.id, profile);
      return profile;
    },
    findById: async (id: string): Promise<FermentationProfile | null> => this.fermentationProfilesMap.get(id) ?? null,
    findByUserId: async (userId: string): Promise<FermentationProfile[]> =>
      Array.from(this.fermentationProfilesMap.values()).filter((p) => p.userId === userId),
    findDefault: async (userId: string): Promise<FermentationProfile | null> =>
      Array.from(this.fermentationProfilesMap.values()).find((p) => p.userId === userId && p.isDefault) ?? null,
    update: async (id: string, data: Partial<FermentationProfile>): Promise<FermentationProfile | null> => {
      const profile = this.fermentationProfilesMap.get(id);
      if (!profile) return null;
      const updated = { ...profile, ...data, updatedAt: new Date().toISOString() };
      this.fermentationProfilesMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.fermentationProfilesMap.delete(id),
    setDefault: async (userId: string, id: string): Promise<void> => {
      for (const [key, profile] of this.fermentationProfilesMap.entries()) {
        if (profile.userId === userId) {
          this.fermentationProfilesMap.set(key, { ...profile, isDefault: profile.id === id });
        }
      }
    },
  };

  styleProfiles = {
    create: async (profile: StyleProfile): Promise<StyleProfile> => {
      this.styleProfilesMap.set(profile.id, profile);
      return profile;
    },
    findById: async (id: string): Promise<StyleProfile | null> => this.styleProfilesMap.get(id) ?? null,
    findByUserId: async (userId: string): Promise<StyleProfile[]> =>
      Array.from(this.styleProfilesMap.values()).filter((p) => p.userId === userId),
    update: async (id: string, data: Partial<StyleProfile>): Promise<StyleProfile | null> => {
      const profile = this.styleProfilesMap.get(id);
      if (!profile) return null;
      const updated = { ...profile, ...data, updatedAt: new Date().toISOString() };
      this.styleProfilesMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.styleProfilesMap.delete(id),
  };

  webhooks = {
    create: async (webhook: Webhook): Promise<Webhook> => {
      this.webhooksMap.set(webhook.id, webhook);
      return webhook;
    },
    findById: async (id: string): Promise<Webhook | null> => this.webhooksMap.get(id) ?? null,
    findByUserId: async (userId: string): Promise<Webhook[]> =>
      Array.from(this.webhooksMap.values()).filter((w) => w.userId === userId),
    findActiveByEvent: async (event: WebhookEventType): Promise<Webhook[]> =>
      Array.from(this.webhooksMap.values()).filter((w) => w.enabled && w.events.includes(event)),
    findAllEnabled: async (): Promise<Webhook[]> =>
      Array.from(this.webhooksMap.values()).filter((w) => w.enabled),
    update: async (id: string, data: Partial<Webhook>): Promise<Webhook | null> => {
      const webhook = this.webhooksMap.get(id);
      if (!webhook) return null;
      const updated = { ...webhook, ...data, updatedAt: new Date().toISOString() };
      this.webhooksMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.webhooksMap.delete(id),
  };

  webhookDeliveries = {
    create: async (delivery: WebhookDelivery): Promise<WebhookDelivery> => {
      this.webhookDeliveriesMap.set(delivery.id, delivery);
      return delivery;
    },
    findById: async (id: string): Promise<WebhookDelivery | null> => this.webhookDeliveriesMap.get(id) ?? null,
    findByWebhookId: async (webhookId: string, params: PaginationParams): Promise<PaginatedResponse<WebhookDelivery>> => {
      const items = Array.from(this.webhookDeliveriesMap.values())
        .filter((d) => d.webhookId === webhookId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return paginate(sortItems(items, params), params);
    },
    findPendingRetries: async (maxRetries: number): Promise<WebhookDelivery[]> =>
      Array.from(this.webhookDeliveriesMap.values()).filter(
        (d) => d.status === "retrying" && d.attempt < maxRetries
      ),
    update: async (id: string, data: Partial<WebhookDelivery>): Promise<WebhookDelivery | null> => {
      const delivery = this.webhookDeliveriesMap.get(id);
      if (!delivery) return null;
      const updated = { ...delivery, ...data };
      this.webhookDeliveriesMap.set(id, updated);
      return updated;
    },
  };

  styles = {
    findAll: async (): Promise<BJCPStyle[]> => Array.from(this.stylesMap.values()),
    findById: async (id: string): Promise<BJCPStyle | null> => this.stylesMap.get(id) ?? null,
    search: async (query: string): Promise<BJCPStyle[]> => {
      const q = query.toLowerCase();
      return Array.from(this.stylesMap.values()).filter(
        (s) => s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q)
      );
    },
  };

  timers = {
    create: async (timer: Timer): Promise<Timer> => {
      this.timersMap.set(timer.id, timer);
      return timer;
    },
    findById: async (id: string): Promise<Timer | null> => this.timersMap.get(id) ?? null,
    findByUserId: async (userId: string, params: PaginationParams): Promise<PaginatedResponse<Timer>> => {
      const items = Array.from(this.timersMap.values())
        .filter((t) => t.userId === userId)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      return paginate(sortItems(items, params), params);
    },
    update: async (id: string, data: Partial<Timer>): Promise<Timer | null> => {
      const timer = this.timersMap.get(id);
      if (!timer) return null;
      const updated = { ...timer, ...data, updatedAt: new Date().toISOString() };
      this.timersMap.set(id, updated);
      return updated;
    },
    softDelete: async (id: string): Promise<boolean> => this.timersMap.delete(id),
  };

  organizations = {
    create: async (org: Organization): Promise<Organization> => {
      this.organizationsMap.set(org.id, org);
      return org;
    },
    findById: async (id: string): Promise<Organization | null> => this.organizationsMap.get(id) ?? null,
    findByUserId: async (userId: string): Promise<Organization[]> =>
      Array.from(this.organizationsMap.values()).filter((o) => o.ownerId === userId),
    findByMemberId: async (userId: string): Promise<Organization[]> => {
      const memberOrgIds = new Set(
        Array.from(this.organizationMembersMap.values())
          .filter((m) => m.userId === userId && m.status === "active")
          .map((m) => m.organizationId)
      );
      return Array.from(this.organizationsMap.values()).filter((o) => memberOrgIds.has(o.id));
    },
    update: async (id: string, data: Partial<Organization>): Promise<Organization | null> => {
      const org = this.organizationsMap.get(id);
      if (!org) return null;
      const updated = { ...org, ...data, updatedAt: new Date().toISOString() };
      this.organizationsMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => {
      const deleted = this.organizationsMap.delete(id);
      if (deleted) {
        for (const [key, member] of this.organizationMembersMap.entries()) {
          if (member.organizationId === id) {
            this.organizationMembersMap.delete(key);
          }
        }
      }
      return deleted;
    },
  };

  organizationMembers = {
    create: async (member: OrganizationMember): Promise<OrganizationMember> => {
      this.organizationMembersMap.set(member.id, member);
      return member;
    },
    findById: async (id: string): Promise<OrganizationMember | null> => this.organizationMembersMap.get(id) ?? null,
    findByOrganizationId: async (organizationId: string): Promise<OrganizationMember[]> =>
      Array.from(this.organizationMembersMap.values())
        .filter((m) => m.organizationId === organizationId)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    findByUserIdAndOrgId: async (userId: string, organizationId: string): Promise<OrganizationMember | null> =>
      Array.from(this.organizationMembersMap.values()).find(
        (m) => m.userId === userId && m.organizationId === organizationId
      ) ?? null,
    findByEmailAndOrgId: async (email: string, organizationId: string): Promise<OrganizationMember | null> =>
      Array.from(this.organizationMembersMap.values()).find(
        (m) => m.email === email && m.organizationId === organizationId
      ) ?? null,
    update: async (id: string, data: Partial<OrganizationMember>): Promise<OrganizationMember | null> => {
      const member = this.organizationMembersMap.get(id);
      if (!member) return null;
      const updated = { ...member, ...data, updatedAt: new Date().toISOString() };
      this.organizationMembersMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.organizationMembersMap.delete(id),
    deleteByOrgAndUser: async (organizationId: string, userId: string): Promise<boolean> => {
      for (const [key, member] of this.organizationMembersMap.entries()) {
        if (member.organizationId === organizationId && member.userId === userId) {
          return this.organizationMembersMap.delete(key);
        }
      }
      return false;
    },
  };

  shareLinks = {
    create: async (link: ShareLink): Promise<ShareLink> => {
      this.shareLinksMap.set(link.id, link);
      return link;
    },
    findById: async (id: string): Promise<ShareLink | null> => this.shareLinksMap.get(id) ?? null,
    findByToken: async (token: string): Promise<ShareLink | null> =>
      Array.from(this.shareLinksMap.values()).find((l) => l.token === token) ?? null,
    findByUserId: async (userId: string): Promise<ShareLink[]> =>
      Array.from(this.shareLinksMap.values())
        .filter((l) => l.userId === userId)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    findByResourceId: async (resourceId: string, type: "recipe" | "batch"): Promise<ShareLink[]> =>
      Array.from(this.shareLinksMap.values()).filter((l) => l.resourceId === resourceId && l.type === type),
    update: async (id: string, data: Partial<ShareLink>): Promise<ShareLink | null> => {
      const link = this.shareLinksMap.get(id);
      if (!link) return null;
      const updated = { ...link, ...data, updatedAt: new Date().toISOString() };
      this.shareLinksMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.shareLinksMap.delete(id),
    incrementViewCount: async (id: string): Promise<ShareLink | null> => {
      const link = this.shareLinksMap.get(id);
      if (!link) return null;
      const updated = { ...link, viewCount: link.viewCount + 1, updatedAt: new Date().toISOString() };
      this.shareLinksMap.set(id, updated);
      return updated;
    },
  };

  comments = {
    create: async (comment: Comment): Promise<Comment> => {
      this.commentsMap.set(comment.id, comment);
      return comment;
    },
    findById: async (id: string): Promise<Comment | null> => this.commentsMap.get(id) ?? null,
    findByShareToken: async (shareToken: string): Promise<Comment[]> =>
      Array.from(this.commentsMap.values())
        .filter((c) => c.shareToken === shareToken)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    update: async (id: string, data: Partial<Comment>): Promise<Comment | null> => {
      const comment = this.commentsMap.get(id);
      if (!comment) return null;
      const updated = { ...comment, ...data, updatedAt: new Date().toISOString() };
      this.commentsMap.set(id, updated);
      return updated;
    },
    delete: async (id: string): Promise<boolean> => this.commentsMap.delete(id),
  };
}

export function seedStyles(styles?: BJCPStyle[]): void {
  if (!styles) return;
  for (const style of styles) {
    storage.stylesMap.set(style.id, style);
  }
}
export const storage = new InMemoryStorage();

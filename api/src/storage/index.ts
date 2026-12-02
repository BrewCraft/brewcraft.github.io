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

export interface StorageAdapter {
  users: UserStorage;
  recipes: RecipeStorage;
  recipeVersions: RecipeVersionStorage;
  batches: BatchStorage;
  batchMeasurements: BatchMeasurementStorage;
  inventory: InventoryStorage;
  waterProfiles: WaterProfileStorage;
  equipmentProfiles: EquipmentProfileStorage;
  mashProfiles: MashProfileStorage;
  fermentationProfiles: FermentationProfileStorage;
  styleProfiles: StyleProfileStorage;
  webhooks: WebhookStorage;
  webhookDeliveries: WebhookDeliveryStorage;
  styles: StyleStorage;
  timers: TimerStorage;
  organizations: OrganizationStorage;
  organizationMembers: OrganizationMemberStorage;
  shareLinks: ShareLinkStorage;
  comments: CommentStorage;
}

export interface UserStorage {
  create(user: User): Promise<User>;
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  update(id: string, data: Partial<User>): Promise<User | null>;
  delete(id: string): Promise<boolean>;
}

export interface RecipeStorage {
  create(recipe: Recipe): Promise<Recipe>;
  findById(id: string): Promise<Recipe | null>;
  findByUserId(userId: string, params: PaginationParams): Promise<PaginatedResponse<Recipe>>;
  findPublic(params: PaginationParams): Promise<PaginatedResponse<Recipe>>;
  update(id: string, data: Partial<Recipe>): Promise<Recipe | null>;
  delete(id: string): Promise<boolean>;
}

export interface RecipeVersionStorage {
  create(version: RecipeVersion): Promise<RecipeVersion>;
  findById(id: string): Promise<RecipeVersion | null>;
  findByRecipeId(recipeId: string, params: PaginationParams): Promise<PaginatedResponse<RecipeVersion>>;
  restore(recipeId: string, versionNumber: number): Promise<Recipe | null>;
}

export interface BatchStorage {
  create(batch: Batch): Promise<Batch>;
  findById(id: string): Promise<Batch | null>;
  findByUserId(userId: string, params: PaginationParams): Promise<PaginatedResponse<Batch>>;
  findByRecipeId(recipeId: string): Promise<Batch[]>;
  update(id: string, data: Partial<Batch>): Promise<Batch | null>;
  delete(id: string): Promise<boolean>;
  addFermentationLog(batchId: string, log: Batch["fermentationLog"][0]): Promise<Batch | null>;
}

export interface BatchMeasurementStorage {
  add(batchId: string, measurement: BatchMeasurement): Promise<BatchMeasurement>;
  findById(id: string): Promise<BatchMeasurement | null>;
  findByBatchId(batchId: string, params: PaginationParams): Promise<PaginatedResponse<BatchMeasurement>>;
  update(id: string, data: Partial<BatchMeasurement>): Promise<BatchMeasurement | null>;
  delete(id: string): Promise<boolean>;
}

export interface InventoryStorage {
  create(item: InventoryItem): Promise<InventoryItem>;
  findById(id: string): Promise<InventoryItem | null>;
  findByUserId(userId: string, params: PaginationParams): Promise<PaginatedResponse<InventoryItem>>;
  findLowStock(userId: string, threshold?: number): Promise<InventoryItem[]>;
  update(id: string, data: Partial<InventoryItem>): Promise<InventoryItem | null>;
  delete(id: string): Promise<boolean>;
  adjustAmount(id: string, delta: number): Promise<InventoryItem | null>;
}

export interface WaterProfileStorage {
  create(profile: WaterProfile): Promise<WaterProfile>;
  findById(id: string): Promise<WaterProfile | null>;
  findByUserId(userId: string): Promise<WaterProfile[]>;
  findDefault(userId: string): Promise<WaterProfile | null>;
  update(id: string, data: Partial<WaterProfile>): Promise<WaterProfile | null>;
  delete(id: string): Promise<boolean>;
  setDefault(userId: string, id: string): Promise<void>;
}

export interface EquipmentProfileStorage {
  create(profile: EquipmentProfile): Promise<EquipmentProfile>;
  findById(id: string): Promise<EquipmentProfile | null>;
  findByUserId(userId: string): Promise<EquipmentProfile[]>;
  findDefault(userId: string): Promise<EquipmentProfile | null>;
  update(id: string, data: Partial<EquipmentProfile>): Promise<EquipmentProfile | null>;
  delete(id: string): Promise<boolean>;
  setDefault(userId: string, id: string): Promise<void>;
}

export interface MashProfileStorage {
  create(profile: MashProfile): Promise<MashProfile>;
  findById(id: string): Promise<MashProfile | null>;
  findByUserId(userId: string): Promise<MashProfile[]>;
  findDefault(userId: string): Promise<MashProfile | null>;
  update(id: string, data: Partial<MashProfile>): Promise<MashProfile | null>;
  delete(id: string): Promise<boolean>;
  setDefault(userId: string, id: string): Promise<void>;
}

export interface FermentationProfileStorage {
  create(profile: FermentationProfile): Promise<FermentationProfile>;
  findById(id: string): Promise<FermentationProfile | null>;
  findByUserId(userId: string): Promise<FermentationProfile[]>;
  findDefault(userId: string): Promise<FermentationProfile | null>;
  update(id: string, data: Partial<FermentationProfile>): Promise<FermentationProfile | null>;
  delete(id: string): Promise<boolean>;
  setDefault(userId: string, id: string): Promise<void>;
}

export interface StyleProfileStorage {
  create(profile: StyleProfile): Promise<StyleProfile>;
  findById(id: string): Promise<StyleProfile | null>;
  findByUserId(userId: string): Promise<StyleProfile[]>;
  update(id: string, data: Partial<StyleProfile>): Promise<StyleProfile | null>;
  delete(id: string): Promise<boolean>;
}

export interface WebhookStorage {
  create(webhook: Webhook): Promise<Webhook>;
  findById(id: string): Promise<Webhook | null>;
  findByUserId(userId: string): Promise<Webhook[]>;
  findActiveByEvent(event: WebhookEventType): Promise<Webhook[]>;
  findAllEnabled(): Promise<Webhook[]>;
  update(id: string, data: Partial<Webhook>): Promise<Webhook | null>;
  delete(id: string): Promise<boolean>;
}

export interface WebhookDeliveryStorage {
  create(delivery: WebhookDelivery): Promise<WebhookDelivery>;
  findById(id: string): Promise<WebhookDelivery | null>;
  findByWebhookId(webhookId: string, params: PaginationParams): Promise<PaginatedResponse<WebhookDelivery>>;
  findPendingRetries(maxRetries: number): Promise<WebhookDelivery[]>;
  update(id: string, data: Partial<WebhookDelivery>): Promise<WebhookDelivery | null>;
}

export interface StyleStorage {
  findAll(): Promise<BJCPStyle[]>;
  findById(id: string): Promise<BJCPStyle | null>;
  search(query: string): Promise<BJCPStyle[]>;
}

export interface TimerStorage {
  create(timer: Timer): Promise<Timer>;
  findById(id: string): Promise<Timer | null>;
  findByUserId(userId: string, params: PaginationParams): Promise<PaginatedResponse<Timer>>;
  update(id: string, data: Partial<Timer>): Promise<Timer | null>;
  softDelete(id: string): Promise<boolean>;
}

export interface OrganizationStorage {
  create(org: Organization): Promise<Organization>;
  findById(id: string): Promise<Organization | null>;
  findByUserId(userId: string): Promise<Organization[]>;
  findByMemberId(userId: string): Promise<Organization[]>;
  update(id: string, data: Partial<Organization>): Promise<Organization | null>;
  delete(id: string): Promise<boolean>;
}

export interface OrganizationMemberStorage {
  create(member: OrganizationMember): Promise<OrganizationMember>;
  findById(id: string): Promise<OrganizationMember | null>;
  findByOrganizationId(organizationId: string): Promise<OrganizationMember[]>;
  findByUserIdAndOrgId(userId: string, organizationId: string): Promise<OrganizationMember | null>;
  findByEmailAndOrgId(email: string, organizationId: string): Promise<OrganizationMember | null>;
  update(id: string, data: Partial<OrganizationMember>): Promise<OrganizationMember | null>;
  delete(id: string): Promise<boolean>;
  deleteByOrgAndUser(organizationId: string, userId: string): Promise<boolean>;
}

export interface ShareLinkStorage {
  create(link: ShareLink): Promise<ShareLink>;
  findById(id: string): Promise<ShareLink | null>;
  findByToken(token: string): Promise<ShareLink | null>;
  findByUserId(userId: string): Promise<ShareLink[]>;
  findByResourceId(resourceId: string, type: "recipe" | "batch"): Promise<ShareLink[]>;
  update(id: string, data: Partial<ShareLink>): Promise<ShareLink | null>;
  delete(id: string): Promise<boolean>;
  incrementViewCount(id: string): Promise<ShareLink | null>;
}

export interface CommentStorage {
  create(comment: Comment): Promise<Comment>;
  findById(id: string): Promise<Comment | null>;
  findByShareToken(shareToken: string): Promise<Comment[]>;
  update(id: string, data: Partial<Comment>): Promise<Comment | null>;
  delete(id: string): Promise<boolean>;
}

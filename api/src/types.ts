export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthToken {
  userId: string;
  email: string;
  iat: number;
  exp: number;
}

export interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  statusCode: number;
}

export interface PaginationParams {
  page: number;
  limit: number;
  sortBy?: string;
  sortOrder?: "asc" | "desc";
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface Recipe {
  id: string;
  userId: string;
  name: string;
  description?: string;
  styleId?: string;
  batchSize: number;
  boilSize: number;
  boilTime: number;
  efficiency: number;
  og: number;
  fg: number;
  abv: number;
  ibu: number;
  srm: number;
  ingredients: RecipeIngredient[];
  mashSteps?: MashStep[];
  fermentationSteps?: FermentationStep[];
  notes?: string;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RecipeIngredient {
  id: string;
  name: string;
  type: "grain" | "hop" | "yeast" | "adjunct" | "water" | "misc";
  amount: number;
  unit: string;
  time?: number;
  use?: string;
  alphaAcid?: number;
  betaAcid?: number;
  color?: number;
  yield?: number;
  notes?: string;
}

export interface MashStep {
  id: string;
  name: string;
  type: "infusion" | "temperature" | "decoction";
  stepTemp: number;
  stepTime: number;
  rampTime?: number;
  endTemp?: number;
  description?: string;
}

export interface FermentationStep {
  id: string;
  name: string;
  type: "primary" | "secondary" | "lagering" | "bottling" | "kegging";
  temperature: number;
  duration: number;
  notes?: string;
}

export interface Batch {
  id: string;
  userId: string;
  recipeId: string;
  recipeSnapshot: Recipe;
  name: string;
  status: "planned" | "brewing" | "fermenting" | "conditioning" | "completed" | "archived";
  brewDate?: string;
  bottleDate?: string;
  actualOg?: number;
  actualFg?: number;
  actualAbv?: number;
  actualIbu?: number;
  actualSrm?: number;
  volume?: number;
  notes?: string;
  fermentationLog: FermentationLogEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface FermentationLogEntry {
  id: string;
  batchId: string;
  date: string;
  gravity?: number;
  temperature?: number;
  ph?: number;
  notes?: string;
}

export interface InventoryItem {
  id: string;
  userId: string;
  name: string;
  type: "grain" | "hop" | "yeast" | "adjunct" | "water" | "misc" | "equipment";
  amount: number;
  unit: string;
  location?: string;
  cost?: number;
  supplier?: string;
  lotNumber?: string;
  expirationDate?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WaterProfile {
  id: string;
  userId: string;
  name: string;
  calcium: number;
  magnesium: number;
  sodium: number;
  sulfate: number;
  chloride: number;
  bicarbonate: number;
  ph?: number;
  notes?: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EquipmentProfile {
  id: string;
  userId: string;
  name: string;
  mashTunVolume: number;
  boilKettleVolume: number;
  evaporationRate: number;
  trubLoss: number;
  grainAbsorption: number;
  hopAbsorption: number;
  efficiency: number;
  notes?: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MashProfile {
  id: string;
  userId: string;
  name: string;
  steps: MashStep[];
  notes?: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FermentationProfile {
  id: string;
  userId: string;
  name: string;
  steps: FermentationStep[];
  notes?: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StyleProfile {
  id: string;
  userId: string;
  name: string;
  category: string;
  subcategory: string;
  ogMin: number;
  ogMax: number;
  fgMin: number;
  fgMax: number;
  ibuMin: number;
  ibuMax: number;
  srmMin: number;
  srmMax: number;
  abvMin: number;
  abvMax: number;
  description: string;
  aroma: string;
  appearance: string;
  flavor: string;
  mouthfeel: string;
  impression: string;
  examples: string[];
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BJCPStyle {
  id: string;
  category: string;
  subcategory: string;
  name: string;
  ogMin: number;
  ogMax: number;
  fgMin: number;
  fgMax: number;
  ibuMin: number;
  ibuMax: number;
  srmMin: number;
  srmMax: number;
  abvMin: number;
  abvMax: number;
  description: string;
  aroma: string;
  appearance: string;
  flavor: string;
  mouthfeel: string;
  impression: string;
  examples: string[];
}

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

export interface WebhookEvent {
  id: string;
  type: WebhookEventType;
  timestamp: string;
  data: unknown;
  webhookId: string;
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

export interface RecipeVersion {
  id: string;
  recipeId: string;
  version: number;
  recipe: Recipe;
  createdAt: string;
  createdBy: string;
}

export interface BatchMeasurement {
  id: string;
  batchId: string;
  date: string;
  gravity?: number;
  temperature?: number;
  ph?: number;
  notes?: string;
  createdAt: string;
}

export interface Timer {
  id: string;
  userId: string;
  batchId?: string;
  recipeId?: string;
  deviceId?: string;
  name: string;
  duration: number;
  remainingTime: number;
  status: "idle" | "running" | "paused" | "completed";
  autoStart: boolean;
  repeat: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  name: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthResponse {
  user: Omit<User, "passwordHash">;
  token: string;
}

export interface CreateRecipeRequest {
  name: string;
  description?: string;
  styleId?: string;
  batchSize: number;
  boilSize: number;
  boilTime: number;
  efficiency: number;
  ingredients: Omit<RecipeIngredient, "id">[];
  mashSteps?: Omit<MashStep, "id">[];
  fermentationSteps?: Omit<FermentationStep, "id">[];
  notes?: string;
  isPublic?: boolean;
}

export type UpdateRecipeRequest = Partial<CreateRecipeRequest>;

export interface CreateBatchRequest {
  recipeId: string;
  name: string;
  status?: Batch["status"];
  brewDate?: string;
  notes?: string;
}

export interface UpdateBatchRequest extends Partial<CreateBatchRequest> {
  actualOg?: number;
  actualFg?: number;
  actualAbv?: number;
  actualIbu?: number;
  actualSrm?: number;
  volume?: number;
}

export interface CreateInventoryItemRequest {
  name: string;
  type: InventoryItem["type"];
  amount: number;
  unit: string;
  location?: string;
  cost?: number;
  supplier?: string;
  lotNumber?: string;
  expirationDate?: string;
  notes?: string;
}

export type UpdateInventoryItemRequest = Partial<CreateInventoryItemRequest>;

export interface CreateWaterProfileRequest {
  name: string;
  calcium: number;
  magnesium: number;
  sodium: number;
  sulfate: number;
  chloride: number;
  bicarbonate: number;
  ph?: number;
  notes?: string;
  isDefault?: boolean;
}

export interface CreateEquipmentProfileRequest {
  name: string;
  mashTunVolume: number;
  boilKettleVolume: number;
  evaporationRate: number;
  trubLoss: number;
  grainAbsorption: number;
  hopAbsorption: number;
  efficiency: number;
  notes?: string;
  isDefault?: boolean;
}

export interface CreateMashProfileRequest {
  name: string;
  steps: Omit<MashStep, "id">[];
  notes?: string;
  isDefault?: boolean;
}

export interface CreateFermentationProfileRequest {
  name: string;
  steps: Omit<FermentationStep, "id">[];
  notes?: string;
  isDefault?: boolean;
}

export interface CreateStyleProfileRequest {
  name: string;
  category: string;
  subcategory: string;
  ogMin: number;
  ogMax: number;
  fgMin: number;
  fgMax: number;
  ibuMin: number;
  ibuMax: number;
  srmMin: number;
  srmMax: number;
  abvMin: number;
  abvMax: number;
  description: string;
  aroma: string;
  appearance: string;
  flavor: string;
  mouthfeel: string;
  impression: string;
  examples?: string[];
  isDefault?: boolean;
}

export interface CreateWebhookRequest {
  name: string;
  url: string;
  events: WebhookEventType[];
  enabled?: boolean;
}

export type UpdateWebhookRequest = Partial<CreateWebhookRequest>;

export interface CreateTimerRequest {
  batchId?: string;
  recipeId?: string;
  deviceId?: string;
  name: string;
  duration: number;
  autoStart?: boolean;
  repeat?: boolean;
}

export interface UpdateTimerRequest extends Partial<CreateTimerRequest> {
  status?: Timer["status"];
  remainingTime?: number;
  updatedAt: string;
}

export type OrganizationRole = "owner" | "admin" | "member" | "viewer";

export interface Organization {
  id: string;
  name: string;
  description?: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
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

export interface ShareLink {
  id: string;
  token: string;
  type: "recipe" | "batch";
  resourceId: string;
  userId: string;
  passwordHash?: string;
  expiresAt?: string;
  allowComments: boolean;
  viewCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface Comment {
  id: string;
  shareToken: string;
  userId?: string;
  userName: string;
  userEmail?: string;
  content: string;
  createdAt: string;
  updatedAt: string;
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

export interface CreateShareLinkRequest {
  recipeId?: string;
  batchId?: string;
  expiresIn?: number;
  password?: string;
  allowComments?: boolean;
}

export interface UpdateShareLinkRequest {
  expiresIn?: number;
  password?: string | null;
  allowComments?: boolean;
}

export interface CreateCommentRequest {
  userName: string;
  userEmail?: string;
  content: string;
}

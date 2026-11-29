import { Router } from "express";
import { z } from "zod";
import crypto from "crypto";
import { requireAuth, AuthenticatedRequest } from "../middleware/auth.js";
import { auditLog } from "../middleware/auditLog.js";
import { validate } from "../middleware/validation.js";
import { apiRateLimiter } from "../middleware/rateLimiter.js";
import { storage } from "../storage/inMemory.js";
import { AppError } from "../middleware/errorHandler.js";
import { Recipe, RecipeIngredient, MashStep, FermentationStep, PaginationParams } from "../types.js";
import { sortItems, paginateResponse } from "../utils/sort.js";
import { emitRecipeEvent } from "../webhooks/events.js";
import { emitBatchEvent } from "../webhooks/events.js";

export const recipesRouter = Router();

const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  search: z.string().optional(),
  styleCode: z.string().optional(),
  favorite: z.coerce.boolean().optional(),
});

const recipeIngredientSchema = z.object({
  name: z.string().min(1).max(200),
  type: z.enum(["grain", "hop", "yeast", "adjunct", "water", "misc"]),
  amount: z.number().positive(),
  unit: z.string(),
  time: z.number().optional(),
  use: z.string().optional(),
  alphaAcid: z.number().optional(),
  betaAcid: z.number().optional(),
  color: z.number().optional(),
  yield: z.number().optional(),
  notes: z.string().optional(),
});

const mashStepSchema = z.object({
  name: z.string().min(1).max(100),
  type: z.enum(["infusion", "temperature", "decoction"]),
  stepTemp: z.number().min(0).max(100),
  stepTime: z.number().min(0),
  rampTime: z.number().min(0).optional(),
  endTemp: z.number().min(0).max(100).optional(),
  description: z.string().optional(),
});

const fermentationStepSchema = z.object({
  name: z.string().min(1).max(100),
  type: z.enum(["primary", "secondary", "lagering", "bottling", "kegging"]),
  temperature: z.number().min(-10).max(50),
  duration: z.number().min(0),
  notes: z.string().optional(),
});

const createRecipeSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().optional(),
  styleId: z.string().optional(),
  batchSize: z.number().positive(),
  boilSize: z.number().positive(),
  boilTime: z.number().positive(),
  efficiency: z.number().min(0).max(100),
  ingredients: z.array(recipeIngredientSchema).min(1),
  mashSteps: z.array(mashStepSchema).optional(),
  fermentationSteps: z.array(fermentationStepSchema).optional(),
  notes: z.string().optional(),
  isPublic: z.boolean().optional(),
});

const updateRecipeSchema = createRecipeSchema.partial();

interface MulterFile {
  fieldname: string;
  originalname: string;
  encoding: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
}

recipesRouter.get("/", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  const { page, limit, sortBy, sortOrder, search, styleCode, favorite } = req.query as unknown as PaginationParams & {
    search?: string;
    styleCode?: string;
    favorite?: boolean;
  };

  let items = Array.from(storage.recipesMap.values()).filter((r) => r.userId === req.user!.userId);

  if (search) {
    const query = (search as string).toLowerCase();
    items = items.filter((r) => r.name.toLowerCase().includes(query) || r.description?.toLowerCase().includes(query));
  }
  if (styleCode) {
    items = items.filter((r) => r.styleId === styleCode);
  }
  if (favorite) {
    items = items.filter((r) => r.isPublic);
  }

  items = sortItems(items, sortBy, sortOrder);
  const response = paginateResponse(items, { page, limit, sortBy, sortOrder });
  res.json({ data: response.data, meta: response.pagination });
});

recipesRouter.post("/", requireAuth, apiRateLimiter, auditLog("create", "recipe"), validate(createRecipeSchema), async (req: AuthenticatedRequest, res) => {
  const now = new Date().toISOString();
  const recipe: Recipe = {
    id: crypto.randomUUID(),
    userId: req.user!.userId,
    ...req.body,
    ingredients: req.body.ingredients.map((i: RecipeIngredient) => ({ ...i, id: crypto.randomUUID() })),
    mashSteps: req.body.mashSteps?.map((s: MashStep) => ({ ...s, id: crypto.randomUUID() })) ?? [],
    fermentationSteps: req.body.fermentationSteps?.map((s: FermentationStep) => ({ ...s, id: crypto.randomUUID() })) ?? [],
    og: 1.050,
    fg: 1.012,
    abv: 5.0,
    ibu: 30,
    srm: 10,
    createdAt: now,
    updatedAt: now,
  };

  await storage.recipes.create(recipe);
  emitRecipeEvent(req.user!.userId, "created", { id: recipe.id, name: recipe.name }).catch((err) => {
    console.error("Failed to emit recipe.created webhook:", err);
  });
  res.status(201).json({ data: recipe });
});

recipesRouter.get("/:id", requireAuth, apiRateLimiter, async (req: AuthenticatedRequest, res) => {
  const recipe = await storage.recipes.findById(req.params.id);
  if (!recipe || recipe.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Recipe not found", 404);
  }
  res.json({ data: recipe });
});

recipesRouter.put("/:id", requireAuth, apiRateLimiter, auditLog("update", "recipe"), validate(updateRecipeSchema), async (req: AuthenticatedRequest, res) => {
  const recipe = await storage.recipes.findById(req.params.id);
  if (!recipe || recipe.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Recipe not found", 404);
  }

  const updatedData = {
    ...req.body,
    ingredients: req.body.ingredients?.map((i: RecipeIngredient) => ({ ...i, id: i.id ?? crypto.randomUUID() })),
    mashSteps: req.body.mashSteps?.map((s: MashStep) => ({ ...s, id: s.id ?? crypto.randomUUID() })),
    fermentationSteps: req.body.fermentationSteps?.map((s: FermentationStep) => ({ ...s, id: s.id ?? crypto.randomUUID() })),
    updatedAt: new Date().toISOString(),
  };

  const updated = await storage.recipes.update(req.params.id, updatedData);
  emitRecipeEvent(req.user!.userId, "updated", { id: updated!.id, name: updated!.name }).catch((err) => {
    console.error("Failed to emit recipe.updated webhook:", err);
  });
  res.json({ data: updated });
});

recipesRouter.patch("/:id", requireAuth, apiRateLimiter, auditLog("update", "recipe"), validate(updateRecipeSchema), async (req: AuthenticatedRequest, res) => {
  const recipe = await storage.recipes.findById(req.params.id);
  if (!recipe || recipe.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Recipe not found", 404);
  }

  const updatedData = {
    ...req.body,
    ingredients: req.body.ingredients?.map((i: RecipeIngredient) => ({ ...i, id: i.id ?? crypto.randomUUID() })),
    mashSteps: req.body.mashSteps?.map((s: MashStep) => ({ ...s, id: s.id ?? crypto.randomUUID() })),
    fermentationSteps: req.body.fermentationSteps?.map((s: FermentationStep) => ({ ...s, id: s.id ?? crypto.randomUUID() })),
    updatedAt: new Date().toISOString(),
  };

  const updated = await storage.recipes.update(req.params.id, updatedData);
  emitRecipeEvent(req.user!.userId, "updated", { id: updated!.id, name: updated!.name }).catch((err) => {
    console.error("Failed to emit recipe.updated webhook:", err);
  });
  res.json({ data: updated });
});

recipesRouter.delete("/:id", requireAuth, apiRateLimiter, auditLog("delete", "recipe"), async (req: AuthenticatedRequest, res) => {
  const recipe = await storage.recipes.findById(req.params.id);
  if (!recipe || recipe.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Recipe not found", 404);
  }
  await storage.recipes.delete(req.params.id);
  emitRecipeEvent(req.user!.userId, "deleted", { id: recipe.id, name: recipe.name }).catch((err) => {
    console.error("Failed to emit recipe.deleted webhook:", err);
  });
  res.status(204).send();
});

recipesRouter.post("/:id/batches", requireAuth, apiRateLimiter, auditLog("create", "batch"), validate(z.object({
  name: z.string().min(1).max(200),
  status: z.enum(["planned", "brewing", "fermenting", "conditioning", "completed", "archived"]).optional(),
  brewDate: z.string().optional(),
  notes: z.string().optional(),
})), async (req: AuthenticatedRequest, res) => {
  const recipe = await storage.recipes.findById(req.params.id);
  if (!recipe || recipe.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Recipe not found", 404);
  }

  const now = new Date().toISOString();
  const batch = {
    id: crypto.randomUUID(),
    userId: req.user!.userId,
    recipeId: req.params.id,
    recipeSnapshot: recipe,
    name: req.body.name,
    status: req.body.status ?? "planned",
    brewDate: req.body.brewDate,
    notes: req.body.notes,
    fermentationLog: [],
    createdAt: now,
    updatedAt: now,
  };

  await storage.batches.create(batch);
  emitBatchEvent(req.user!.userId, "created", { id: batch.id, name: batch.name, status: batch.status, recipeId: batch.recipeId }).catch((err) => {
    console.error("Failed to emit batch.created webhook:", err);
  });
  res.status(201).json({ data: batch });
});

recipesRouter.get("/:id/versions", requireAuth, apiRateLimiter, validate(paginationSchema, "query"), async (req: AuthenticatedRequest, res) => {
  const recipe = await storage.recipes.findById(req.params.id);
  if (!recipe || recipe.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Recipe not found", 404);
  }
  const versions = await storage.recipeVersions.findByRecipeId(req.params.id, req.query as unknown as PaginationParams);
  res.json({ data: versions.data, meta: versions.pagination });
});

recipesRouter.post("/:id/versions/:version/restore", requireAuth, apiRateLimiter, auditLog("restore", "recipe_version"), async (req: AuthenticatedRequest, res) => {
  const recipe = await storage.recipes.findById(req.params.id);
  if (!recipe || recipe.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Recipe not found", 404);
  }
  const versionNum = parseInt(req.params.version, 10);
  const restored = await storage.recipeVersions.restore(req.params.id, versionNum);
  res.json({ data: restored });
});

recipesRouter.post("/import", requireAuth, apiRateLimiter, auditLog("import", "recipe"), async (req: AuthenticatedRequest, res) => {
  const files = req.files as Record<string, MulterFile[]> | undefined;
  if (!files || !files.file || files.file.length === 0) {
    throw new AppError("BAD_REQUEST", "No file uploaded", 400);
  }

  const file = files.file[0];
  const content = file.buffer.toString("utf-8");
  let recipes: Partial<Recipe>[] = [];

  if (file.mimetype === "application/xml" || file.originalname.endsWith(".xml")) {
    recipes = parseBeerXML(content);
  } else if (file.mimetype === "application/json" || file.originalname.endsWith(".json")) {
    recipes = parseBeerJSON(content);
  } else {
    throw new AppError("BAD_REQUEST", "Unsupported file format. Use BeerXML or BeerJSON", 400);
  }

  const created: Recipe[] = [];
  const now = new Date().toISOString();
  for (const r of recipes) {
    const recipe: Recipe = {
      id: crypto.randomUUID(),
      userId: req.user!.userId,
      name: r.name ?? "Imported Recipe",
      description: r.description,
      styleId: r.styleId,
      batchSize: r.batchSize ?? 20,
      boilSize: r.boilSize ?? 25,
      boilTime: r.boilTime ?? 60,
      efficiency: r.efficiency ?? 75,
      ingredients: (r.ingredients ?? []).map((i: RecipeIngredient) => ({ ...i, id: crypto.randomUUID() })),
      mashSteps: (r.mashSteps ?? []).map((s: MashStep) => ({ ...s, id: crypto.randomUUID() })),
      fermentationSteps: (r.fermentationSteps ?? []).map((s: FermentationStep) => ({ ...s, id: crypto.randomUUID() })),
      og: 1.050,
      fg: 1.012,
      abv: 5.0,
      ibu: 30,
      srm: 10,
      notes: r.notes,
      isPublic: false,
      createdAt: now,
      updatedAt: now,
    };
    await storage.recipes.create(recipe);
    emitRecipeEvent(req.user!.userId, "created", { id: recipe.id, name: recipe.name }).catch((err) => {
      console.error("Failed to emit recipe.created webhook:", err);
    });
    created.push(recipe);
  }

  res.status(201).json({ data: created });
});

recipesRouter.get("/:id/export", requireAuth, apiRateLimiter, validate(z.object({
  format: z.enum(["beerxml", "beerjson", "pdf"]).default("beerjson"),
}), "query"), async (req: AuthenticatedRequest, res) => {
  const recipe = await storage.recipes.findById(req.params.id);
  if (!recipe || recipe.userId !== req.user!.userId) {
    throw new AppError("NOT_FOUND", "Recipe not found", 404);
  }

  const format = (req.query.format as "beerxml" | "beerjson" | "pdf") ?? "beerjson";
  let content: string;
  let mimeType: string;
  let filename: string;

  if (format === "beerxml") {
    content = generateBeerXML(recipe);
    mimeType = "application/xml";
    filename = `${recipe.name.replace(/[^a-z0-9]/gi, "_")}.xml`;
  } else if (format === "beerjson") {
    content = JSON.stringify(recipeToBeerJSON(recipe), null, 2);
    mimeType = "application/json";
    filename = `${recipe.name.replace(/[^a-z0-9]/gi, "_")}.json`;
  } else {
    content = generatePDF(recipe);
    mimeType = "application/pdf";
    filename = `${recipe.name.replace(/[^a-z0-9]/gi, "_")}.pdf`;
  }

  res.setHeader("Content-Type", mimeType);
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(content);
});

function parseBeerXML(_xml: string): Partial<Recipe>[] {
  return [];
}

function parseBeerJSON(json: string): Partial<Recipe>[] {
  try {
    const data = JSON.parse(json);
    return Array.isArray(data) ? data : [data];
  } catch {
    return [];
  }
}

function generateBeerXML(recipe: Recipe): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<recipe>\n  <name>${recipe.name}</name>\n</recipe>`;
}

function recipeToBeerJSON(recipe: Recipe): object {
  return {
    name: recipe.name,
    description: recipe.description,
    batchSize: recipe.batchSize,
    boilSize: recipe.boilSize,
    boilTime: recipe.boilTime,
    efficiency: recipe.efficiency,
    ingredients: recipe.ingredients,
    mashSteps: recipe.mashSteps,
    fermentationSteps: recipe.fermentationSteps,
  };
}

function generatePDF(_recipe: Recipe): string {
  return `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n%%EOF`;
}

declare module "express" {
  interface Request {
    files?: Record<string, MulterFile[]>;
  }
}

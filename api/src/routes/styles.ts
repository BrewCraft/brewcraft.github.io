import { Router } from "express";
import { z } from "zod";
import { apiRateLimiter } from "../middleware/rateLimiter.js";
import { storage } from "../storage/inMemory.js";
import { AppError } from "../middleware/errorHandler.js";
import { BJCPStyle, PaginationParams } from "../types.js";
import { validate } from "../middleware/validation.js";
import { sortItems, paginateResponse } from "../utils/sort.js";

export const stylesRouter = Router();

const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
  search: z.string().optional(),
  category: z.string().optional(),
});

stylesRouter.get("/", apiRateLimiter, validate(paginationSchema, "query"), async (req, res) => {
  const { page, limit, sortBy, sortOrder, search, category } = req.query as unknown as PaginationParams & {
    search?: string;
    category?: string;
  };

  let items = Array.from(storage.stylesMap.values());

  if (search) {
    const query = search.toLowerCase();
    items = items.filter((s) => s.name.toLowerCase().includes(query) || s.category.toLowerCase().includes(query));
  }
  if (category) {
    items = items.filter((s) => s.category === category);
  }

  items = sortItems(items, sortBy, sortOrder);
  const response = paginateResponse(items, { page, limit, sortBy, sortOrder });
  res.json({ data: response.data, meta: response.pagination });
});

stylesRouter.get("/:code", apiRateLimiter, async (req, res) => {
  const style = await storage.styles.findById(req.params.code);
  if (!style) throw new AppError("NOT_FOUND", "Style not found", 404);
  res.json({ data: style });
});

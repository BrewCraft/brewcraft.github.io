import { PaginationParams, PaginatedResponse } from "../types.js";

export function getSortValue(item: Record<string, unknown>, key: string): unknown {
  return item[key];
}

export function sortItems<T>(items: T[], sortBy?: string, sortOrder?: "asc" | "desc"): T[] {
  if (!sortBy) return items;
  const order = sortOrder === "asc" ? 1 : -1;
  return [...items].sort((a, b) => {
    const aObj = a as Record<string, unknown>;
    const bObj = b as Record<string, unknown>;
    const aVal = aObj[sortBy];
    const bVal = bObj[sortBy];
    if (aVal == null && bVal == null) return 0;
    if (aVal == null) return 1 * order;
    if (bVal == null) return -1 * order;
    if (typeof aVal === "string" && typeof bVal === "string") {
      return aVal.localeCompare(bVal) * order;
    }
    if (typeof aVal === "number" && typeof bVal === "number") {
      return (aVal - bVal) * order;
    }
    if (aVal instanceof Date && bVal instanceof Date) {
      return (aVal.getTime() - bVal.getTime()) * order;
    }
    return String(aVal).localeCompare(String(bVal)) * order;
  });
}

export function paginateResponse<T>(items: T[], params: PaginationParams): PaginatedResponse<T> {
  const page = Math.max(1, params.page);
  const limit = Math.min(100, Math.max(1, params.limit));
  const start = (page - 1) * limit;
  const end = start + limit;
  const data = items.slice(start, end);
  return {
    data,
    pagination: { page, limit, total: items.length, totalPages: Math.ceil(items.length / limit) },
  };
}

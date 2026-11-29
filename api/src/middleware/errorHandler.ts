import { Request, Response, NextFunction } from "express";
import { logger } from "../logger.js";
import { ApiError } from "../types.js";
import { ZodError } from "zod";

export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(code: string, message: string, statusCode: number, details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    Error.captureStackTrace(this, this.constructor);
  }
}

export function errorHandler(err: Error, _req: Request, res: Response, _next: NextFunction): void {
  logger.error({ err }, "Unhandled error");

  if (err instanceof ZodError) {
    const details: Record<string, string[]> = {};
    for (const issue of err.issues) {
      const path = issue.path.join(".");
      if (!details[path]) details[path] = [];
      details[path].push(issue.message);
    }

    res.status(400).json({
      code: "VALIDATION_ERROR",
      message: "Request validation failed",
      details,
      statusCode: 400,
    } satisfies ApiError);
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      code: err.code,
      message: err.message,
      details: err.details,
      statusCode: err.statusCode,
    } satisfies ApiError);
    return;
  }

  if (err.name === "JsonWebTokenError") {
    res.status(401).json({
      code: "INVALID_TOKEN",
      message: "Invalid token",
      statusCode: 401,
    } satisfies ApiError);
    return;
  }

  if (err.name === "TokenExpiredError") {
    res.status(401).json({
      code: "TOKEN_EXPIRED",
      message: "Token has expired",
      statusCode: 401,
    } satisfies ApiError);
    return;
  }

  res.status(500).json({
    code: "INTERNAL_ERROR",
    message: "An unexpected error occurred",
    statusCode: 500,
  } satisfies ApiError);
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    code: "NOT_FOUND",
    message: "Resource not found",
    statusCode: 404,
  } satisfies ApiError);
}

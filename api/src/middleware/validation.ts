import { Request, Response, NextFunction } from "express";
import { AnyZodObject, ZodError } from "zod";
import { logger } from "../logger.js";
import { ApiError } from "../types.js";

export function validate(schema: AnyZodObject, source: "body" | "query" | "params" = "body") {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await schema.parseAsync(req[source]);
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const details: Record<string, string[]> = {};
        for (const issue of error.issues) {
          const path = issue.path.join(".");
          if (!details[path]) details[path] = [];
          details[path].push(issue.message);
        }

        const apiError: ApiError = {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details,
          statusCode: 400,
        };

        logger.warn({ error: apiError }, "Validation failed");
        res.status(400).json(apiError);
        return;
      }

      next(error);
    }
  };
}

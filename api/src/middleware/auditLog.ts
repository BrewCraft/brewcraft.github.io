import { Request, Response, NextFunction } from "express";
import { logger } from "../logger.js";
import { AuthenticatedRequest } from "./auth.js";

export interface AuditLogEntry {
  userId: string;
  userEmail: string;
  resource: string;
  resourceId: string;
  action: "create" | "update" | "delete" | "login" | "logout" | "failed_login" | "restore" | "import" | "export" | "deduct" | "bulk_upsert" | "start" | "pause" | "complete" | "reset" | "test" | "regenerate_secret";
  timestamp: string;
  metadata?: Record<string, unknown>;
  ip: string;
  userAgent: string;
}

const sensitiveFields = ["password", "passwordHash", "token", "secret", "authorization"];

function sanitizeBody(body: unknown): unknown {
  if (!body || typeof body !== "object") return body;
  const sanitized = { ...body } as Record<string, unknown>;
  for (const key of Object.keys(sanitized)) {
    if (sensitiveFields.some((f) => key.toLowerCase().includes(f.toLowerCase()))) {
      sanitized[key] = "[REDACTED]";
    }
  }
  return sanitized;
}

export function auditLog(action: AuditLogEntry["action"], resource: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const originalSend = res.send;
    let responseBody: unknown;

    res.send = function (body?: unknown): Response {
      responseBody = body;
      return originalSend.call(this, body);
    };

    res.on("finish", () => {
      if (!req.user) return;

      const entry: AuditLogEntry = {
        userId: req.user.userId,
        userEmail: req.user.email,
        resource,
        resourceId: req.params.id ?? req.body?.id ?? "unknown",
        action,
        timestamp: new Date().toISOString(),
        metadata: {
          method: req.method,
          path: req.path,
          query: sanitizeBody(req.query),
          body: sanitizeBody(req.body),
          responseStatus: res.statusCode,
        },
        ip: req.ip ?? req.socket.remoteAddress ?? "unknown",
        userAgent: req.headers["user-agent"] ?? "unknown",
      };

      logger.info({ audit: entry }, "Audit log entry");
    });

    next();
  };
}

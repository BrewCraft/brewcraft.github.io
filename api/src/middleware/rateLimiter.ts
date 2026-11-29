import rateLimit from "express-rate-limit";
import { config } from "../config.js";
import { Request } from "express";

export const createRateLimiter = (options?: {
  windowMs?: number;
  max?: number;
  keyGenerator?: (req: Request) => string;
}) => {
  return rateLimit({
    windowMs: options?.windowMs ?? config.RATE_LIMIT_WINDOW_MS,
    max: options?.max ?? config.RATE_LIMIT_MAX_REQUESTS,
    keyGenerator: options?.keyGenerator ?? defaultKeyGenerator,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many requests, please try again later",
      });
    },
  });
};

function defaultKeyGenerator(req: Request): string {
  const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const userAgent = req.headers["user-agent"] ?? "unknown";
  return `${ip}:${userAgent}`;
}

export const apiRateLimiter = createRateLimiter();
export const authRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
});
export const webhookRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
});

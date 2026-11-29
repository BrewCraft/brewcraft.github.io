import { Router } from "express";
import { z } from "zod";
import crypto from "crypto";
import { requireAuth, AuthenticatedRequest, generateToken, hashPassword, verifyPassword } from "../middleware/auth.js";
import { auditLog } from "../middleware/auditLog.js";
import { validate } from "../middleware/validation.js";
import { authRateLimiter } from "../middleware/rateLimiter.js";
import { storage } from "../storage/inMemory.js";
import { AppError } from "../middleware/errorHandler.js";
import { User } from "../types.js";

export const authRouter = Router();

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  name: z.string().min(1).max(100),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

authRouter.post("/register", authRateLimiter, validate(registerSchema), async (req, res) => {
  const { email, password, name } = req.body;

  const existing = await storage.users.findByEmail(email);
  if (existing) {
    throw new AppError("EMAIL_EXISTS", "Email already registered", 409);
  }

  const passwordHash = await hashPassword(password);
  const user: User = {
    id: crypto.randomUUID(),
    email,
    name,
    passwordHash,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await storage.users.create(user);
  const token = generateToken(user);

  res.status(201).json({
    data: {
      user: { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt, updatedAt: user.updatedAt },
      token,
    },
  });
});

authRouter.post("/login", authRateLimiter, validate(loginSchema), async (req, res) => {
  const { email, password } = req.body;

  const user = await storage.users.findByEmail(email);
  if (!user || !(await verifyPassword(password, user.passwordHash))) {
    throw new AppError("INVALID_CREDENTIALS", "Invalid email or password", 401);
  }

  const token = generateToken(user);
  res.json({
    data: {
      user: { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt, updatedAt: user.updatedAt },
      token,
    },
  });
});

authRouter.get("/me", requireAuth, async (req: AuthenticatedRequest, res) => {
  const user = await storage.users.findById(req.user!.userId);
  if (!user) throw new AppError("NOT_FOUND", "User not found", 404);
  res.json({
    data: { id: user.id, email: user.email, name: user.name, createdAt: user.createdAt, updatedAt: user.updatedAt },
  });
});

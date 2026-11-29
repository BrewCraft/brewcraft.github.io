import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { logger } from "../logger.js";
import { AuthToken, User } from "../types.js";
import { hashPassword as bcryptHash, verifyPassword as bcryptVerify } from "../utils/crypto.js";

export interface AuthenticatedRequest extends Request {
  user?: AuthToken;
  userData?: User;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ code: "UNAUTHORIZED", message: "Missing or invalid authorization header" });
    return;
  }

  const token = authHeader.slice(7);

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET) as AuthToken;
    req.user = decoded;
    next();
  } catch (error) {
    logger.warn({ error }, "JWT verification failed");
    res.status(401).json({ code: "INVALID_TOKEN", message: "Invalid or expired token" });
  }
}

export function optionalAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    next();
    return;
  }

  const token = authHeader.slice(7);

  try {
    const decoded = jwt.verify(token, config.JWT_SECRET) as AuthToken;
    req.user = decoded;
  } catch {
    // Ignore invalid tokens for optional auth
  }

  next();
}

export function generateToken(user: User): string {
  return jwt.sign(
    { userId: user.id, email: user.email },
    config.JWT_SECRET,
    { expiresIn: config.JWT_EXPIRES_IN } as jwt.SignOptions
  );
}

export function verifyToken(token: string): AuthToken | null {
  try {
    return jwt.verify(token, config.JWT_SECRET) as AuthToken;
  } catch {
    return null;
  }
}

export async function hashPassword(password: string): Promise<string> {
  return bcryptHash(password);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcryptVerify(password, hash);
}

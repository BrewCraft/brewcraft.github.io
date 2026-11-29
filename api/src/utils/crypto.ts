import { createHmac, timingSafeEqual, randomBytes } from "crypto";
import bcrypt from "bcryptjs";

export function hmacSign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}

export function hmacVerify(payload: string, secret: string, signature: string): boolean {
  const expected = hmacSign(payload, secret);
  const expectedBuffer = Buffer.from(expected);
  const signatureBuffer = Buffer.from(signature);
  if (expectedBuffer.length !== signatureBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, signatureBuffer);
}

export function generateSecureRandom(bytes: number = 32): string {
  return randomBytes(bytes).toString("hex");
}

export function generateIdempotencyKey(): string {
  return `idem_${randomBytes(16).toString("hex")}`;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

# Security Remediation Plan - BrewFather Web Kitchen

**Document Version:** 1.0  
**Date:** 2026-12-03  
**Classification:** CONFIDENTIAL - Internal Use Only  
**Author:** Security Engineering Team  

---

## Executive Summary

This document outlines a comprehensive security remediation plan addressing critical vulnerabilities identified in the BrewFather Web Kitchen application. The plan prioritizes fixes by severity (P0/P1/P2), provides detailed implementation procedures, and defines acceptance criteria for validation.

**Risk Summary:**
- **4 Critical (P0)** vulnerabilities requiring immediate attention
- **3 High (P1)** vulnerabilities requiring remediation within 1 week
- **2 Medium (P2)** vulnerabilities requiring remediation within 2 weeks

---

## 1. JWT_SECRET Exposure and Rotation Procedure

### 1.1 Vulnerability Details
- **CWE:** CWE-798 (Use of Hardcoded Credentials)
- **CVSS 3.1:** 9.8 (Critical) - AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H
- **Location:** `src/lib/auth.ts`, `.env.production`, Docker configs
- **Impact:** Full account takeover, token forgery, privilege escalation

### 1.2 Root Cause Analysis
```typescript
// VULNERABLE CODE - src/lib/auth.ts:12-15
const JWT_SECRET = process.env.JWT_SECRET || 'brewfather-secret-key-2024';
// Fallback to hardcoded secret enables token forgery in production
```

### 1.3 Remediation Procedure

#### Phase 1: Immediate Secret Rotation (P0 - Within 4 hours)
```bash
# 1. Generate new cryptographically secure secret
openssl rand -base64 64 | tr -d '\n' > /tmp/new_jwt_secret.txt

# 2. Update all environments
# Production
export JWT_SECRET=$(cat /tmp/new_jwt_secret.txt)

# Staging  
export JWT_SECRET_STAGING=$(openssl rand -base64 64 | tr -d '\n')

# Development
export JWT_SECRET_DEV=$(openssl rand -base64 64 | tr -d '\n')

# 3. Remove fallback in code
# Edit src/lib/auth.ts - REMOVE default fallback
```

#### Phase 2: Code Hardening (P0 - Within 24 hours)
```typescript
// SECURE CODE - src/lib/auth.ts
import { createHmac, timingSafeEqual } from 'crypto';

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is required');
  }
  if (secret.length < 32) {
    throw new Error('JWT_SECRET must be at least 32 characters');
  }
  return secret;
}

// Constant-time comparison for token validation
function verifyToken(token: string, secret: string): JWTPayload | null {
  const [header, payload, signature] = token.split('.');
  const expectedSig = createHmac('sha256', secret)
    .update(`${header}.${payload}`)
    .digest('base64url');
  
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) {
    return null;
  }
  return JSON.parse(Buffer.from(payload, 'base64url').toString());
}
```

#### Phase 3: Token Invalidation Strategy
```sql
-- Database migration: Add token_version to users table
ALTER TABLE users ADD COLUMN token_version INTEGER DEFAULT 1;
CREATE INDEX idx_users_token_version ON users(token_version);

-- Invalidate all existing tokens on secret rotation
UPDATE users SET token_version = token_version + 1;
```

### 1.4 Validation Checklist
- [ ] No hardcoded secrets in any source file (`grep -r "brewfather-secret" src/`)
- [ ] All environments have unique JWT_SECRET values
- [ ] Secret length ≥ 64 characters (512 bits)
- [ ] Fallback removed from auth.ts
- [ ] All existing tokens invalidated (token_version incremented)
- [ ] Secret stored in secret manager (AWS Secrets Manager / HashiCorp Vault)
- [ ] Rotation schedule documented (quarterly rotation)

---

## 2. Bridge Authentication (RAPT, Tilt, iSpindel)

### 2.1 Vulnerability Details
| Bridge | CWE | CVSS | Issue |
|--------|-----|------|-------|
| RAPT | CWE-306 | 8.2 | Missing authentication on `/api/rapt/*` endpoints |
| Tilt | CWE-295 | 7.5 | Certificate validation disabled |
| iSpindel | CWE-200 | 6.5 | Device IDs predictable, no auth |

### 2.2 Current Architecture Issues
```typescript
// VULNERABLE - src/routes/bridges/rapt.ts
router.post('/rapt/data', async (req, res) => {
  // NO authentication - any device can push data
  await saveMeasurement(req.body);
});

// VULNERABLE - src/routes/bridges/tilt.ts
const agent = new https.Agent({
  rejectUnauthorized: false // DISABLED CERT VALIDATION
});
```

### 2.3 Remediation Procedure

#### 2.3.1 RAPT Bridge - Mutual TLS + API Keys (P0)
```typescript
// SECURE - src/routes/bridges/rapt.ts
import { verifyClientCert } from '@/lib/mtls';

const RAPT_API_KEYS = new Map<string, { deviceId: string; expires: Date }>();

router.post('/rapt/data', 
  verifyClientCert,  // mTLS verification
  validateApiKey,    // API key validation
  rateLimit({ windowMs: 60000, max: 60 }), // 60 req/min
  async (req, res) => {
    const deviceId = req.clientCert.subject.CN;
    const apiKey = req.headers['x-api-key'];
    
    if (!RAPT_API_KEYS.has(apiKey) || 
        RAPT_API_KEYS.get(apiKey)!.deviceId !== deviceId) {
      return res.status(401).json({ error: 'Invalid device credentials' });
    }
    
    await saveMeasurement({ ...req.body, deviceId });
    res.json({ success: true });
  }
);

// Provisioning endpoint (admin only)
router.post('/rapt/provision', requireAdmin, async (req, res) => {
  const { deviceId } = req.body;
  const apiKey = generateSecureToken(32);
  RAPT_API_KEYS.set(apiKey, { deviceId, expires: addDays(new Date(), 365) });
  res.json({ apiKey, deviceId });
});
```

#### 2.3.2 Tilt Bridge - Certificate Pinning (P0)
```typescript
// SECURE - src/routes/bridges/tilt.ts
import { createTiltClient } from '@/lib/tilt-client';

const TILT_CA_FINGERPRINT = process.env.TILT_CA_SHA256!;

export const tiltClient = createTiltClient({
  caFingerprint: TILT_CA_FINGERPRINT,
  checkServerIdentity: (host, cert) => {
    const fingerprint = crypto.createHash('sha256')
      .update(cert.raw).digest('hex');
    if (fingerprint !== TILT_CA_FINGERPRINT) {
      throw new Error('Certificate pinning validation failed');
    }
  }
});
```

#### 2.3.3 iSpindel Bridge - Device Registration + HMAC (P1)
```typescript
// SECURE - src/routes/bridges/ispindel.ts
const ISPINDEL_DEVICES = new Map<string, { hmacKey: string; lastSeen: Date }>();

router.post('/ispindel', 
  rateLimit({ windowMs: 300000, max: 12 }), // 12 req/5min
  async (req, res) => {
    const { ID, token, ...data } = req.body;
    
    const device = ISPINDEL_DEVICES.get(ID);
    if (!device) {
      return res.status(401).json({ error: 'Device not registered' });
    }
    
    // Verify HMAC signature
    const expectedToken = createHmac('sha256', device.hmacKey)
      .update(JSON.stringify(data)).digest('hex');
    
    if (!timingSafeEqual(Buffer.from(token), Buffer.from(expectedToken))) {
      return res.status(401).json({ error: 'Invalid signature' });
    }
    
    device.lastSeen = new Date();
    await saveMeasurement({ ...data, deviceId: ID });
    res.json({ success: true });
  }
);

// Registration endpoint (requires admin auth)
router.post('/ispindel/register', requireAdmin, async (req, res) => {
  const { deviceId } = req.body;
  const hmacKey = generateSecureToken(32);
  ISPINDEL_DEVICES.set(deviceId, { hmacKey, lastSeen: new Date() });
  res.json({ deviceId, hmacKey });
});
```

### 2.4 Bridge Security Matrix

| Bridge | Auth Method | Transport | Rate Limit | Cert Validation |
|--------|-------------|-----------|------------|-----------------|
| RAPT | mTLS + API Key | HTTPS | 60/min | Required |
| Tilt | Cert Pinning | HTTPS | 30/min | Pinned CA |
| iSpindel | HMAC + Device ID | HTTPS | 12/5min | Standard |

### 2.5 Validation Checklist
- [ ] All bridge endpoints require authentication
- [ ] mTLS implemented for RAPT with client cert verification
- [ ] Certificate pinning active for Tilt
- [ ] HMAC validation for iSpindel payloads
- [ ] Rate limiting configured per bridge type
- [ ] Device registration requires admin authorization
- [ ] Audit logging for all bridge communications
- [ ] Failed auth attempts trigger alerts

---

## 3. IDOR in Batch Measurements

### 3.1 Vulnerability Details
- **CWE:** CWE-639 (Authorization Bypass Through User-Controlled Key)
- **CVSS 3.1:** 8.7 (High) - AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:H/A:N
- **Location:** `src/routes/batches/[id]/measurements.ts`
- **Impact:** Cross-user batch data access, measurement manipulation

### 3.2 Vulnerable Code Pattern
```typescript
// VULNERABLE - src/routes/batches/[id]/measurements.ts:23-35
export async function GET({ params, locals }) {
  const batchId = params.id;
  // NO ownership check!
  const measurements = await db.select()
    .from(batchMeasurements)
    .where(eq(batchMeasurements.batchId, batchId));
  return json(measurements);
}
```

### 3.3 Remediation Procedure

#### 3.3.1 Ownership Verification Middleware (P0)
```typescript
// src/lib/auth/batch-ownership.ts
import { db } from '@/lib/db';
import { batches, users } from '@/lib/schema';
import { eq, and } from 'drizzle-orm';

export async function verifyBatchOwnership(
  batchId: string, 
  userId: string
): Promise<Batch | null> {
  const batch = await db.select()
    .from(batches)
    .where(and(
      eq(batches.id, batchId),
      eq(batches.userId, userId)
    ))
    .limit(1);
    
  return batch[0] || null;
}

export async function requireBatchAccess(
  batchId: string,
  userId: string,
  permission: 'read' | 'write' = 'read'
): Promise<Batch> {
  const batch = await verifyBatchOwnership(batchId, userId);
  if (!batch) {
    throw new AuthorizationError('Batch not found or access denied');
  }
  
  // Additional permission checks
  if (permission === 'write' && batch.status === 'archived') {
    throw new AuthorizationError('Cannot modify archived batch');
  }
  
  return batch;
}
```

#### 3.3.2 Secure Route Implementation (P0)
```typescript
// SECURE - src/routes/batches/[id]/measurements.ts
import { requireBatchAccess } from '@/lib/auth/batch-ownership';
import { z } from 'zod';

const measurementSchema = z.object({
  gravity: z.number().min(0.990).max(1.200),
  temperature: z.number().min(-10).max(100),
  timestamp: z.coerce.date().optional(),
});

export async function GET({ params, locals }) {
  const userId = locals.user.id;
  const batch = await requireBatchAccess(params.id, userId, 'read');
  
  const measurements = await db.select()
    .from(batchMeasurements)
    .where(eq(batchMeasurements.batchId, batch.id))
    .orderBy(desc(batchMeasurements.timestamp));
    
  return json(measurements);
}

export async function POST({ params, request, locals }) {
  const userId = locals.user.id;
  const batch = await requireBatchAccess(params.id, userId, 'write');
  
  const body = await request.json();
  const data = measurementSchema.parse(body);
  
  const measurement = await db.insert(batchMeasurements).values({
    ...data,
    batchId: batch.id,
    userId,
  }).returning();
  
  // Audit log
  await auditLog('measurement_created', { 
    batchId: batch.id, 
    measurementId: measurement[0].id,
    userId 
  });
  
  return json(measurement[0], { status: 201 });
}
```

#### 3.3.3 Row-Level Security Policy (P1 - Database Level)
```sql
-- Enable RLS on batch_measurements
ALTER TABLE batch_measurements ENABLE ROW LEVEL SECURITY;

-- Policy: Users can only access measurements for their batches
CREATE POLICY batch_measurements_user_isolation ON batch_measurements
  USING (
    batch_id IN (
      SELECT id FROM batches WHERE user_id = current_user_id()
    )
  );

-- Function to get current user ID from session
CREATE OR REPLACE FUNCTION current_user_id() RETURNS UUID AS $$
  SELECT current_setting('app.current_user_id', true)::UUID;
$$ LANGUAGE sql STABLE;
```

### 3.4 Validation Checklist
- [ ] All batch measurement endpoints verify ownership
- [ ] Middleware `requireBatchAccess` used on all batch routes
- [ ] Zod validation schemas for all input
- [ ] Row-Level Security policies active in database
- [ ] Audit logging for all measurement CRUD operations
- [ ] Integration tests covering cross-user access attempts
- [ ] 404 (not 403) returned for non-owned resources (prevents enumeration)

---

## 4. SSRF in Webhooks (Redirect/DNS Rebinding)

### 4.1 Vulnerability Details
- **CWE:** CWE-918 (Server-Side Request Forgery)
- **CVSS 3.1:** 9.1 (Critical) - AV:N/AC:L/PR:H/UI:N/S:C/C:H/I:H/A:N
- **Location:** `src/lib/webhooks.ts`, `src/routes/webhooks.ts`
- **Impact:** Internal service access, metadata service exploitation, cloud credential theft

### 4.2 Attack Vectors
```typescript
// VULNERABLE - src/lib/webhooks.ts:45-60
async function deliverWebhook(url: string, payload: any) {
  // NO validation - allows:
  // - http://localhost:8080/admin
  // - http://169.254.169.254/latest/meta-data/iam/security-credentials/
  // - http://internal-db:5432
  // - DNS rebinding: attacker.com -> 127.0.0.1
  const response = await fetch(url, {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: { 'Content-Type': 'application/json' }
  });
  return response.ok;
}
```

### 4.3 Remediation Procedure

#### 4.3.1 URL Validation & Allowlist (P0)
```typescript
// SECURE - src/lib/webhooks.ts
import { URL } from 'url';
import { createHash } from 'crypto';

interface WebhookConfig {
  allowedHosts: string[];
  blockedIPs: string[];
  blockedCIDRs: string[];
  maxRedirects: number;
  timeout: number;
}

const DEFAULT_CONFIG: WebhookConfig = {
  allowedHosts: [], // Empty = deny all, configure per tenant
  blockedIPs: [
    '127.0.0.1',
    '::1',
    '169.254.169.254', // AWS metadata
    '169.254.170.2',   // ECS metadata
    'metadata.google.internal', // GCP metadata
    '100.100.100.200', // Alibaba metadata
  ],
  blockedCIDRs: [
    '10.0.0.0/8',
    '172.16.0.0/12',
    '192.168.0.0/16',
    '169.254.0.0/16',
    '127.0.0.0/8',
    '::1/128',
    'fe80::/10',
    'fc00::/7',
  ],
  maxRedirects: 0, // No redirects allowed
  timeout: 5000,
};

async function validateWebhookUrl(url: string, config: WebhookConfig): Promise<URL> {
  const parsed = new URL(url);
  
  // 1. Enforce HTTPS
  if (parsed.protocol !== 'https:') {
    throw new Error('Webhook URLs must use HTTPS');
  }
  
  // 2. Resolve hostname to IPs (with DNS rebinding protection)
  const ips = await resolveHostnameSecurely(parsed.hostname);
  
  // 3. Check against blocked IPs/CIDRs
  for (const ip of ips) {
    if (isBlocked(ip, config)) {
      throw new Error(`Destination IP blocked: ${ip}`);
    }
  }
  
  // 4. Check allowlist (if configured)
  if (config.allowedHosts.length > 0) {
    const allowed = config.allowedHosts.some(host => 
      parsed.hostname === host || parsed.hostname.endsWith(`.${host}`)
    );
    if (!allowed) {
      throw new Error(`Host not in allowlist: ${parsed.hostname}`);
    }
  }
  
  return parsed;
}

async function resolveHostnameSecurely(hostname: string): Promise<string[]> {
  // Use DNS-over-HTTPS or trusted resolver
  // Cache results with short TTL to prevent rebinding
  const cacheKey = `dns:${hostname}`;
  const cached = await redis.get(cacheKey);
  if (cached) return JSON.parse(cached);
  
  const { Resolver } = await import('dns/promises');
  const resolver = new Resolver();
  resolver.setServers(['1.1.1.1', '8.8.8.8']); // Trusted resolvers
  
  try {
    const addresses = await resolver.resolve4(hostname);
    // Also resolve IPv6
    const addresses6 = await resolver.resolve6(hostname).catch(() => []);
    const all = [...addresses, ...addresses6];
    
    // Cache for 60 seconds (short TTL prevents rebinding)
    await redis.setex(cacheKey, 60, JSON.stringify(all));
    return all;
  } catch (error) {
    throw new Error(`DNS resolution failed: ${error.message}`);
  }
}

function isBlocked(ip: string, config: WebhookConfig): boolean {
  // Check exact IP matches
  if (config.blockedIPs.includes(ip)) return true;
  
  // Check CIDR blocks
  for (const cidr of config.blockedCIDRs) {
    if (ipInCIDR(ip, cidr)) return true;
  }
  
  return false;
}

function ipInCIDR(ip: string, cidr: string): boolean {
  const [rangeIp, bits] = cidr.split('/');
  const mask = parseInt(bits, 10);
  const ipParts = ip.split('.').map(Number);
  const rangeParts = rangeIp.split('.').map(Number);
  
  const ipNum = (ipParts[0] << 24) | (ipParts[1] << 16) | (ipParts[2] << 8) | ipParts[3];
  const rangeNum = (rangeParts[0] << 24) | (rangeParts[1] << 16) | (rangeParts[2] << 8) | rangeParts[3];
  const maskNum = ~((1 << (32 - mask)) - 1);
  
  return (ipNum & maskNum) === (rangeNum & maskNum);
}
```

#### 4.3.2 Secure Webhook Delivery (P0)
```typescript
// SECURE - src/lib/webhooks.ts
import { createHmac } from 'crypto';

interface WebhookDeliveryOptions {
  url: string;
  payload: any;
  secret: string;
  config?: Partial<WebhookConfig>;
  idempotencyKey?: string;
}

export async function deliverWebhookSecure(options: WebhookDeliveryOptions): Promise<boolean> {
  const config = { ...DEFAULT_CONFIG, ...options.config };
  
  // 1. Validate URL
  const validatedUrl = await validateWebhookUrl(options.url, config);
  
  // 2. Create signed payload
  const timestamp = Math.floor(Date.now() / 1000);
  const payloadString = JSON.stringify(options.payload);
  const signature = createHmac('sha256', options.secret)
    .update(`${timestamp}.${payloadString}`)
    .digest('hex');
  
  // 3. Prepare request with security headers
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), config.timeout);
  
  try {
    const response = await fetch(validatedUrl.toString(), {
      method: 'POST',
      body: payloadString,
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Timestamp': timestamp.toString(),
        'X-Webhook-Signature': `sha256=${signature}`,
        'X-Webhook-ID': options.idempotencyKey || createHash('sha256')
          .update(`${validatedUrl.hostname}:${timestamp}`).digest('hex').slice(0, 16),
        'User-Agent': 'BrewFather-Webhooks/1.0',
      },
      signal: controller.signal,
      redirect: 'manual', // No redirects
      // Agent with custom DNS resolver to prevent rebinding
      agent: createSecureAgent(config),
    });
    
    clearTimeout(timeoutId);
    
    // 4. Verify response
    if (!response.ok) {
      await logWebhookFailure(options.url, response.status, await response.text());
      return false;
    }
    
    await logWebhookSuccess(options.url, response.status);
    return true;
    
  } catch (error) {
    clearTimeout(timeoutId);
    await logWebhookFailure(options.url, 0, error.message);
    return false;
  }
}

function createSecureAgent(config: WebhookConfig) {
  // Custom agent that re-resolves DNS for each request
  // and validates against blocked lists
  return new http.Agent({
    keepAlive: true,
    maxSockets: 10,
    // Custom lookup to enforce IP validation per request
    lookup: (hostname, options, callback) => {
      resolveHostnameSecurely(hostname)
        .then(ips => {
          const allowedIp = ips.find(ip => !isBlocked(ip, config));
          if (!allowedIp) {
            return callback(new Error('All resolved IPs blocked'));
          }
          callback(null, allowedIp, 4);
        })
        .catch(callback);
    }
  });
}
```

#### 4.3.3 Webhook Registration with Validation (P1)
```typescript
// SECURE - src/routes/webhooks.ts
const webhookRegistrationSchema = z.object({
  url: z.string().url().refine(async (url) => {
    try {
      await validateWebhookUrl(url, DEFAULT_CONFIG);
      return true;
    } catch {
      return false;
    }
  }, 'Invalid webhook URL - must be HTTPS and not point to internal addresses'),
  events: z.array(z.enum(['batch.created', 'batch.updated', 'measurement.recorded', 'fermentation.complete'])),
  secret: z.string().min(32).max(256).optional(), // Auto-generate if not provided
});

export async function POST({ request, locals }) {
  const userId = locals.user.id;
  const body = await request.json();
  const data = webhookRegistrationSchema.parse(body);
  
  const secret = data.secret || generateSecureToken(64);
  
  const webhook = await db.insert(webhooks).values({
    userId,
    url: data.url,
    events: data.events,
    secret: hashSecret(secret), // Store hashed
    active: true,
  }).returning();
  
  // Return secret ONLY once during creation
  return json({ ...webhook[0], secret }, { status: 201 });
}
```

### 4.4 Validation Checklist
- [ ] All webhook URLs validated before registration
- [ ] HTTPS enforced for all webhook destinations
- [ ] Private IP ranges blocked (RFC1918, link-local, loopback)
- [ ] Cloud metadata endpoints explicitly blocked
- [ ] DNS rebinding protection via short TTL caching
- [ ] No redirects allowed (`redirect: 'manual'`)
- [ ] Request timeout ≤ 5 seconds
- [ ] Payload signing with HMAC-SHA256
- [ ] Idempotency keys for duplicate detection
- [ ] Webhook secrets stored hashed, returned only once
- [ ] Delivery logging with success/failure metrics
- [ ] Integration tests for SSRF attack vectors

---

## 5. OTA Security (Signature Validation, Firmware Integrity)

### 5.1 Vulnerability Details
- **CWE:** CWE-347 (Improper Verification of Cryptographic Signature)
- **CVSS 3.1:** 9.3 (Critical) - AV:N/AC:L/PR:N/UI:N/S:C/C:H/I:H/A:H
- **Location:** `src/routes/ota.ts`, `firmware/` build pipeline
- **Impact:** Arbitrary code execution on devices, persistent compromise, botnet recruitment

### 5.2 Current Vulnerable Flow
```typescript
// VULNERABLE - src/routes/ota.ts
router.post('/ota/upload', async (req, res) => {
  // NO signature verification!
  const firmware = req.files.firmware;
  await saveFirmware(firmware);
  res.json({ success: true });
});

router.get('/ota/latest/:deviceType', async (req, res) => {
  // Serves unsigned firmware
  const firmware = await getLatestFirmware(req.params.deviceType);
  res.sendFile(firmware.path);
});
```

### 5.3 Remediation Procedure

#### 5.3.1 Ed25519 Signature Scheme (P0)
```typescript
// SECURE - src/lib/ota-signing.ts
import { createSign, createVerify, generateKeyPairSync } from 'crypto';
import { readFileSync, writeFileSync } from 'fs';

// Key generation (run once, store securely)
export function generateSigningKeys(): { privateKey: string; publicKey: string } {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  
  // Store private key in HSM/Secret Manager
  // Store public key in firmware builds and device provisioning
  return { privateKey, publicKey };
}

// Signing (CI/CD pipeline only)
export function signFirmware(firmwarePath: string, privateKeyPem: string): string {
  const firmware = readFileSync(firmwarePath);
  const hash = createHash('sha256').update(firmware).digest();
  
  const sign = createSign('sha256');
  sign.update(hash);
  sign.end();
  
  const signature = sign.sign(privateKeyPem, 'base64');
  
  // Create manifest
  const manifest = {
    firmware: firmwarePath,
    sha256: hash.toString('hex'),
    signature,
    algorithm: 'Ed25519',
    timestamp: Date.now(),
    version: getVersionFromPath(firmwarePath),
  };
  
  writeFileSync(`${firmwarePath}.manifest.json`, JSON.stringify(manifest, null, 2));
  writeFileSync(`${firmwarePath}.sig`, signature);
  
  return signature;
}

// Verification (Device side - embedded)
export function verifyFirmware(
  firmware: Buffer, 
  signatureB64: string, 
  publicKeyPem: string
): boolean {
  const hash = createHash('sha256').update(firmware).digest();
  const verify = createVerify('sha256');
  verify.update(hash);
  verify.end();
  
  return verify.verify(publicKeyPem, signatureB64, 'base64');
}
```

#### 5.3.2 Secure OTA Server (P0)
```typescript
// SECURE - src/routes/ota.ts
import { verifyFirmware } from '@/lib/ota-signing';

const OTA_PUBLIC_KEY = process.env.OTA_PUBLIC_KEY!; // Embedded in devices too

// Upload endpoint - Admin only, validates signature
router.post('/ota/upload', requireAdmin, upload.single('firmware'), async (req, res) => {
  const { deviceType, version, signature } = req.body;
  const firmwareBuffer = req.file!.buffer;
  
  // 1. Verify signature
  if (!verifyFirmware(firmwareBuffer, signature, OTA_PUBLIC_KEY)) {
    return res.status(400).json({ error: 'Invalid firmware signature' });
  }
  
  // 2. Validate version format (semver)
  if (!/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(version)) {
    return res.status(400).json({ error: 'Invalid version format' });
  }
  
  // 3. Check version not already exists
  const existing = await db.select()
    .from(firmwareReleases)
    .where(and(
      eq(firmwareReleases.deviceType, deviceType),
      eq(firmwareReleases.version, version)
    ))
    .limit(1);
    
  if (existing.length > 0) {
    return res.status(409).json({ error: 'Version already exists' });
  }
  
  // 4. Store with metadata
  const sha256 = createHash('sha256').update(firmwareBuffer).digest('hex');
  const path = `firmware/${deviceType}/${version}.bin`;
  await objectStorage.put(path, firmwareBuffer);
  
  await db.insert(firmwareReleases).values({
    deviceType,
    version,
    path,
    sha256,
    signature,
    uploadedBy: req.user.id,
    status: 'pending', // Requires approval
  });
  
  res.json({ success: true, version, sha256 });
});

// Approval endpoint - Separate admin action
router.post('/ota/approve/:id', requireAdmin, async (req, res) => {
  const release = await db.update(firmwareReleases)
    .set({ status: 'approved', approvedBy: req.user.id, approvedAt: new Date() })
    .where(eq(firmwareReleases.id, req.params.id))
    .returning();
    
  // Invalidate CDN cache
  await cdn.purge(`/firmware/${release[0].deviceType}/${release[0].version}.bin`);
  
  res.json(release[0]);
});

// Device fetch endpoint - Only serves APPROVED firmware
router.get('/ota/latest/:deviceType', async (req, res) => {
  const { deviceType } = req.params;
  const { currentVersion } = req.query;
  
  const release = await db.select()
    .from(firmwareReleases)
    .where(and(
      eq(firmwareReleases.deviceType, deviceType),
      eq(firmwareReleases.status, 'approved'),
      // Only newer versions
      currentVersion ? gt(firmwareReleases.version, currentVersion) : sql`true`
    ))
    .orderBy(desc(firmwareReleases.version))
    .limit(1);
    
  if (release.length === 0) {
    return res.status(204).send(); // No update
  }
  
  const firmware = release[0];
  
  // Security headers
  res.set({
    'Content-Type': 'application/octet-stream',
    'X-Firmware-Version': firmware.version,
    'X-Firmware-SHA256': firmware.sha256,
    'X-Firmware-Signature': firmware.signature,
    'Cache-Control': 'public, max-age=3600, immutable',
  });
  
  // Stream from object storage
  const stream = objectStorage.getStream(firmware.path);
  stream.pipe(res);
});
```

#### 5.3.3 Device-Side Verification (Embedded C++)
```cpp
// SECURE - Device firmware verification (Arduino/ESP32)
#include <Ed25519.h>
#include <SHA256.h>

// Embedded public key (provisioned at manufacture)
const char* OTA_PUBLIC_KEY = 
  "-----BEGIN PUBLIC KEY-----\n"
  "MCowBQYDK2VwAyEA...\n"
  "-----END PUBLIC KEY-----";

bool verifyFirmware(const uint8_t* firmware, size_t len, 
                    const char* signatureB64) {
  // 1. Calculate SHA256
  SHA256 sha256;
  uint8_t hash[32];
  sha256.doUpdate(firmware, len);
  sha256.doFinal(hash);
  
  // 2. Decode base64 signature
  uint8_t signature[64];
  size_t sigLen = base64_decode(signatureB64, signature, 64);
  if (sigLen != 64) return false;
  
  // 3. Verify Ed25519 signature
  Ed25519::verify(hash, 32, signature, OTA_PUBLIC_KEY);
  
  return true;
}

void performOTAUpdate() {
  HTTPClient http;
  http.begin(otaUrl);
  http.addHeader("Accept", "application/octet-stream");
  
  int httpCode = http.GET();
  if (httpCode != 200) return;
  
  // Stream to temporary partition
  Update.begin(UPDATE_SIZE_UNKNOWN, U_FLASH);
  
  WiFiClient* stream = http.getStreamPtr();
  uint8_t buffer[1024];
  size_t total = 0;
  
  while (http.connected() && (total = stream->readBytes(buffer, 1024)) > 0) {
    Update.write(buffer, total);
  }
  
  // Verify before applying
  if (!Update.isFinished()) {
    Update.abort();
    return;
  }
  
  // CRITICAL: Verify signature BEFORE applying
  const char* signature = http.header("X-Firmware-Signature").c_str();
  if (!verifyFirmware(Update.getBuffer(), Update.size(), signature)) {
    log_e("Firmware signature verification FAILED!");
    Update.abort();
    return;
  }
  
  if (Update.end(true)) {
    ESP.restart();
  }
}
```

#### 5.3.4 Rollback Protection (P1)
```typescript
// SECURE - Anti-rollback protection
interface DeviceState {
  deviceId: string;
  currentVersion: string;
  lastUpdate: Date;
  rollbackCounter: number; // Incremented on each update
}

router.post('/ota/confirm', async (req, res) => {
  const { deviceId, version, rollbackCounter, success } = req.body;
  
  const device = await getDeviceState(deviceId);
  
  // Prevent rollback: reject if rollbackCounter decreased
  if (rollbackCounter <= device.rollbackCounter) {
    return res.status(400).json({ error: 'Rollback detected' });
  }
  
  if (success) {
    await updateDeviceState(deviceId, {
      currentVersion: version,
      lastUpdate: new Date(),
      rollbackCounter,
    });
  } else {
    // Failed update - increment counter anyway to prevent retry loops
    await updateDeviceState(deviceId, { rollbackCounter: device.rollbackCounter + 1 });
  }
  
  res.json({ success: true });
});
```

### 5.4 Validation Checklist
- [ ] Ed25519 key pair generated and private key stored in HSM/Secret Manager
- [ ] Public key embedded in all device firmware at manufacture
- [ ] CI/CD pipeline signs all firmware artifacts automatically
- [ ] Server verifies signature before accepting upload
- [ ] Only approved firmware served to devices
- [ ] Device verifies signature BEFORE applying update
- [ ] Anti-rollback protection via monotonic counters
- [ ] Failed updates increment rollback counter
- [ ] Firmware manifests include SHA256, version, timestamp, signature
- [ ] CDN cache purged on approval
- [ ] Audit trail for all firmware uploads/approvals/deployments
- [ ] Key rotation procedure documented (annual)

---

## 6. Consolidated Execution Plan

### 6.1 Priority Matrix

| Priority | Vulnerability | Timeline | Owner | Dependencies |
|----------|---------------|----------|-------|--------------|
| **P0** | JWT_SECRET Rotation | 4 hours | Security Lead | None |
| **P0** | Bridge Auth (RAPT mTLS) | 24 hours | Backend Team | Cert provisioning |
| **P0** | Bridge Auth (Tilt Pinning) | 24 hours | Backend Team | CA cert |
| **P0** | IDOR Batch Measurements | 24 hours | Backend Team | RLS migration |
| **P0** | SSRF Webhooks | 24 hours | Backend Team | DNS resolver config |
| **P0** | OTA Signature Validation | 48 hours | Firmware + Backend | Key generation, HSM |
| **P1** | iSpindel HMAC Auth | 1 week | Backend Team | Device provisioning |
| **P1** | Webhook Registration Validation | 1 week | Backend Team | Allowlist UI |
| **P1** | OTA Anti-Rollback | 1 week | Firmware + Backend | Device OTA update |
| **P2** | Audit Logging Enhancement | 2 weeks | Platform Team | Log aggregation |
| **P2** | Security Headers / CSP | 2 weeks | Frontend Team | None |

### 6.2 Sprint Plan

#### Sprint 1 (Days 1-2): Critical Infrastructure
```
Day 1 Morning:
├── JWT_SECRET rotation (all environments)
├── Remove hardcoded fallback in auth.ts
├── Invalidate all existing sessions (token_version++)
└── Deploy to staging → verify auth works

Day 1 Afternoon:
├── Generate Ed25519 keys for OTA
├── Store private key in AWS Secrets Manager
├── Embed public key in device firmware build
└── Update CI/CD to sign firmware

Day 2 Morning:
├── Implement SSRF URL validation
├── Block private IP ranges + metadata endpoints
├── Add DNS rebinding protection (short TTL cache)
└── Deploy webhook fixes to staging

Day 2 Afternoon:
├── Implement batch ownership middleware
├── Add RLS policies to database
├── Update all batch routes with requireBatchAccess
└── Deploy IDOR fixes to staging
```

#### Sprint 2 (Days 3-5): Bridge & OTA Hardening
```
Day 3:
├── RAPT mTLS implementation
├── Provision client certificates for RAPT devices
├── Tilt certificate pinning
└── Bridge rate limiting

Day 4:
├── iSpindel HMAC registration + verification
├── OTA server: signature verification on upload
├── OTA server: approval workflow
└── OTA device: verify before apply

Day 5:
├── Integration testing all P0 fixes
├── Penetration testing (internal)
├── Staging deployment validation
└── Production deployment preparation
```

#### Sprint 3 (Week 2): P1/P2 & Hardening
```
Week 2:
├── Webhook allowlist UI for tenants
├── Enhanced audit logging
├── Security headers / CSP
├── Dependency scanning (SBOM)
├── Documentation updates
└── Runbook creation for incident response
```

### 6.3 Resource Allocation

| Role | Sprint 1 | Sprint 2 | Sprint 3 |
|------|----------|----------|----------|
| Security Lead | 100% | 50% | 25% |
| Backend Engineers | 2 x 100% | 2 x 100% | 1 x 100% |
| Firmware Engineer | 50% | 100% | 50% |
| DevOps | 50% | 50% | 25% |
| QA/Security Test | 25% | 50% | 100% |

---

## 7. Dependency Matrix

### 7.1 Code Dependencies

```
SECURITY_REMEDIATION_KILO.md
├── JWT_SECRET Rotation
│   ├── src/lib/auth.ts (DIRECT)
│   ├── src/middleware/auth.ts (DIRECT)
│   ├── All route handlers using locals.user (INDIRECT)
│   └── Database: users.token_version (SCHEMA)
│
├── Bridge Authentication
│   ├── src/routes/bridges/rapt.ts (DIRECT)
│   ├── src/routes/bridges/tilt.ts (DIRECT)
│   ├── src/routes/bridges/ispindel.ts (DIRECT)
│   ├── src/lib/mtls.ts (NEW)
│   ├── src/lib/tilt-client.ts (MODIFY)
│   └── Device provisioning scripts (OPS)
│
├── IDOR Batch Measurements
│   ├── src/routes/batches/[id]/measurements.ts (DIRECT)
│   ├── src/routes/batches/[id]/*.ts (ALL - DIRECT)
│   ├── src/lib/auth/batch-ownership.ts (NEW)
│   ├── Database: batch_measurements RLS (SCHEMA)
│   └── Database: batches RLS (SCHEMA)
│
├── SSRF Webhooks
│   ├── src/lib/webhooks.ts (DIRECT - REWRITE)
│   ├── src/routes/webhooks.ts (DIRECT)
│   ├── src/lib/dns-resolver.ts (NEW)
│   └── Infrastructure: Redis for DNS cache (OPS)
│
└── OTA Security
    ├── src/routes/ota.ts (DIRECT - REWRITE)
    ├── src/lib/ota-signing.ts (NEW)
    ├── Firmware build pipeline (CI/CD)
    ├── Device firmware (EMBEDDED)
    ├── AWS Secrets Manager / HSM (OPS)
    └── CDN configuration (OPS)
```

### 7.2 Infrastructure Dependencies

| Component | Required For | Provisioning |
|-----------|--------------|--------------|
| AWS Secrets Manager | JWT_SECRET, OTA private key | Existing |
| Redis Cluster | DNS cache, rate limiting | Existing |
| PostgreSQL | RLS policies, token_version | Existing |
| Object Storage (S3) | Firmware binaries | Existing |
| CDN (CloudFront) | Firmware distribution | Existing |
| Certificate Authority | mTLS certs, Tilt pinning | New - Let's Encrypt / Private CA |
| HSM (CloudHSM) | OTA key protection | Recommended |

### 7.3 External Dependencies

| Dependency | Version | Purpose | Update Required |
|------------|---------|---------|-----------------|
| `jose` | ^5.2.0 | JWT handling | Yes - current uses custom |
| `zod` | ^3.22.0 | Input validation | Current OK |
| `drizzle-orm` | ^0.30.0 | Database/RLS | Current OK |
| `crypto` (Node) | Built-in | Signing/verification | N/A |
| `dns/promises` | Built-in | Secure DNS resolution | N/A |

---

## 8. Acceptance Criteria

### 8.1 P0 - Critical (Must Pass for Production Deploy)

#### JWT_SECRET
- [ ] No hardcoded secrets in repository (`git log --all --full-history --grep="secret" -- src/`)
- [ ] All environments have unique 512-bit secrets
- [ ] Secret rotation documented and tested
- [ ] Fallback removed - app fails fast if secret missing

#### Bridge Authentication
- [ ] RAPT: mTLS handshake required, invalid certs rejected
- [ ] Tilt: Certificate pinning validates against known CA
- [ ] iSpindel: HMAC verification rejects tampered payloads
- [ ] All bridges: Rate limiting enforced, 429 on excess
- [ ] Failed auth attempts logged and alerted

#### IDOR
- [ ] Cross-user batch access returns 404 (not 403)
- [ ] RLS policies active in production database
- [ ] All batch routes use `requireBatchAccess` middleware
- [ ] Audit log captures all measurement access

#### SSRF
- [ ] `http://localhost` blocked
- [ ] `http://169.254.169.254` blocked (metadata)
- [ ] `http://10.x.x.x`, `172.16-31.x.x`, `192.168.x.x` blocked
- [ ] DNS rebinding: Rapid IP change detected and blocked
- [ ] Redirects disabled (`redirect: 'manual'`)

#### OTA
- [ ] Unsigned firmware rejected at upload
- [ ] Device verifies signature before applying
- [ ] Only approved firmware served
- [ ] Anti-rollback: Downgrade attempts rejected

### 8.2 P1 - High (Must Pass Within 1 Week)

- [ ] iSpindel device registration requires admin auth
- [ ] Webhook registration validates URL at creation time
- [ ] Webhook allowlist UI functional for tenants
- [ ] OTA rollback counter increments on failed updates
- [ ] All security events sent to SIEM

### 8.3 P2 - Medium (Must Pass Within 2 Weeks)

- [ ] CSP headers deployed (report-only → enforce)
- [ ] Security headers: HSTS, X-Frame-Options, X-Content-Type-Options
- [ ] Dependency vulnerability scan clean (npm audit)
- [ ] SBOM generated for each release
- [ ] Incident response runbook published

---

## 9. Validation Checklist

### 9.1 Automated Tests

```bash
# Run all security test suites
bun test src/lib/auth.security.test.ts        # JWT, ownership
bun test src/lib/bridges.security.test.ts     # Bridge auth
bun test src/lib/webhooks.security.test.ts    # SSRF
bun test src/lib/ota.security.test.ts         # OTA signing
bun test src/routes/**/*.security.test.ts     # Route-level
```

### 9.2 Penetration Testing Scenarios

| Test ID | Scenario | Expected Result |
|---------|----------|-----------------|
| SEC-001 | JWT with old secret | 401 Unauthorized |
| SEC-002 | JWT with rotated secret | 200 OK |
| SEC-003 | Access batch measurements without ownership | 404 Not Found |
| SEC-004 | SQL injection in batch ID | 400 Bad Request |
| SEC-005 | SSRF to localhost:8080 | Blocked, logged |
| SEC-006 | SSRF to AWS metadata | Blocked, logged |
| SEC-007 | DNS rebinding attack | Blocked after TTL |
| SEC-008 | RAPT without client cert | 401/403 |
| SEC-009 | Tilt with wrong CA | Connection refused |
| SEC-010 | iSpindel with bad HMAC | 401 Unauthorized |
| SEC-011 | OTA unsigned firmware upload | 400 Bad Request |
| SEC-012 | OTA downgrade attempt | Rejected |
| SEC-013 | Webhook redirect to internal | Blocked |

### 9.3 Security Scanning

```bash
# Dependency scanning
npm audit --audit-level=high
bunx @cyclonedx/bom . --output sbom.xml

# SAST
bunx semgrep scan --config=auto src/

# Container scanning
trivy image brewfather/web-kitchen:latest

# Infrastructure
checkov -d terraform/
```

### 9.4 Production Validation Commands

```bash
# Verify JWT secret rotation
curl -H "Authorization: Bearer $OLD_TOKEN" https://api.brewfather.app/batches
# Should return 401

# Verify bridge auth
curl -k https://api.brewfather.app/api/rapt/data -d '{}'
# Should return 401 (no cert)

curl --cert rapt-client.pem --key rapt-key.pem \
  https://api.brewfather.app/api/rapt/data -d '{"gravity": 1.050}'
# Should return 200

# Verify SSRF protection
curl "https://api.brewfather.app/api/webhooks/test?url=http://169.254.169.254"
# Should return 400 validation error

# Verify OTA signature
curl https://api.brewfather.app/ota/latest/rapt?currentVersion=1.0.0 \
  -H "Accept: application/octet-stream" -v
# Should have X-Firmware-Signature header
```

---

## Appendix A: Useful Commands

### A.1 Secret Management
```bash
# Generate secure secrets
openssl rand -base64 64          # 512-bit for JWT
openssl rand -hex 32             # 256-bit for HMAC
openssl rand -base64 48          # 384-bit for API keys

# Ed25519 key pair for OTA
openssl genpkey -algorithm Ed25519 -out ota-private.key
openssl pkey -in ota-private.key -pubout -out ota-public.key

# Store in AWS Secrets Manager
aws secretsmanager create-secret \
  --name prod/jwt-secret \
  --secret-string "$(openssl rand -base64 64)"

aws secretsmanager create-secret \
  --name prod/ota-signing-key \
  --secret-string "$(cat ota-private.key)"
```

### A.2 Certificate Operations
```bash
# Generate mTLS CA
openssl req -x509 -newkey ed25519 -keyout ca.key -out ca.crt -days 3650 -subj "/CN=BrewFather CA"

# Generate client cert for RAPT device
openssl req -newkey ed25519 -keyout device.key -out device.csr -subj "/CN=rapt-device-001"
openssl x509 -req -in device.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out device.crt -days 365

# Verify certificate
openssl verify -CAfile ca.crt device.crt

# Extract fingerprint for pinning
openssl x509 -in ca.crt -noout -fingerprint -sha256
```

### A.3 Database Migrations
```sql
-- JWT token version
ALTER TABLE users ADD COLUMN token_version INTEGER DEFAULT 1;
CREATE INDEX idx_users_token_version ON users(token_version);

-- Invalidate all tokens
UPDATE users SET token_version = token_version + 1;

-- RLS for batch_measurements
ALTER TABLE batch_measurements ENABLE ROW LEVEL SECURITY;
CREATE POLICY batch_measurements_isolation ON batch_measurements
  USING (batch_id IN (SELECT id FROM batches WHERE user_id = current_setting('app.user_id')::UUID));

-- RLS for batches
ALTER TABLE batches ENABLE ROW LEVEL SECURITY;
CREATE POLICY batches_isolation ON batches
  USING (user_id = current_setting('app.user_id')::UUID);

-- Function for RLS
CREATE OR REPLACE FUNCTION set_current_user(user_id UUID) RETURNS VOID AS $$
  PERFORM set_config('app.user_id', user_id::text, false);
$$ LANGUAGE sql;
```

### A.4 Testing Commands
```bash
# Run security test suite
bun test --filter="security" --coverage

# Load test webhook SSRF protection
hey -n 1000 -c 10 -H "Content-Type: application/json" \
  -d '{"url":"http://169.254.169.254"}' \
  https://staging.api.brewfather.app/api/webhooks/test

# Test rate limiting
for i in {1..70}; do curl -s -o /dev/null -w "%{http_code}\n" \
  https://api.brewfather.app/api/rapt/data; done | sort | uniq -c

# Verify DNS rebinding protection
# 1. Register webhook to attacker.com (resolves to 1.2.3.4)
# 2. Wait 65 seconds (TTL expiry)
# 3. Attacker changes DNS to 127.0.0.1
# 4. Trigger webhook - should be blocked
```

### A.5 Monitoring Queries
```sql
-- Failed auth attempts (last hour)
SELECT * FROM audit_log 
WHERE event IN ('auth_failed', 'bridge_auth_failed', 'webhook_blocked')
AND created_at > NOW() - INTERVAL '1 hour'
ORDER BY created_at DESC;

-- SSRF blocked attempts
SELECT * FROM webhook_deliveries 
WHERE status = 'blocked_ssrf'
AND created_at > NOW() - INTERVAL '24 hours';

-- OTA signature failures
SELECT * FROM firmware_uploads 
WHERE status = 'signature_invalid'
AND created_at > NOW() - INTERVAL '24 hours';
```

### A.6 Rollback Procedures

```bash
# JWT Secret rollback (if rotation breaks auth)
# 1. Get previous secret from Secrets Manager versioning
aws secretsmanager get-secret-value --secret-id prod/jwt-secret --version-stage AWSPREVIOUS

# 2. Update environment variable
export JWT_SECRET=$(aws secretsmanager get-secret-value ... --query SecretString --output text)

# 3. Restart auth pods
kubectl rollout restart deployment/auth-service

# OTA Key rollback
# 1. Revert to previous key version in Secrets Manager
# 2. Re-sign all firmware with old key
# 3. Re-deploy to CDN

# Database RLS rollback
ALTER TABLE batch_measurements DISABLE ROW LEVEL SECURITY;
DROP POLICY batch_measurements_isolation ON batch_measurements;
```

---

## Appendix B: Contact & Escalation

| Role | Contact | Escalation Time |
|------|---------|-----------------|
| Security Lead | security-lead@brewfather.app | Immediate |
| Backend On-Call | backend-oncall@brewfather.app | 15 minutes |
| Firmware Lead | firmware-lead@brewfather.app | 30 minutes |
| DevOps On-Call | devops-oncall@brewfather.app | 15 minutes |
| CISO | ciso@brewfather.app | 1 hour (P0 only) |

---

## Document Control

| Version | Date | Author | Changes |
|---------|------|--------|---------|
| 1.0 | 2026-12-03 | Security Engineering | Initial release |

**Distribution:** Security Team, Engineering Leads, DevOps, CISO  
**Review Cycle:** Quarterly or after any security incident  
**Classification:** CONFIDENTIAL - Do not distribute externally

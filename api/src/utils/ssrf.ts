import { logger } from "../logger.js";

const PRIVATE_IP_RANGES = [
  /^10\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
  /^192\.168\./,
  /^127\./,
  /^169\.254\./,
  /^::1$/,
  /^fe80::/,
  /^fc00::/,
  /^fd00::/,
];

const METADATA_HOSTS = [
  "169.254.169.254",
  "metadata.google.internal",
  "metadata.azure.com",
  "169.254.169.254",
];

export function isPrivateIp(hostname: string): boolean {
  return PRIVATE_IP_RANGES.some((range) => range.test(hostname));
}

export function isMetadataEndpoint(hostname: string): boolean {
  return METADATA_HOSTS.includes(hostname.toLowerCase());
}

export function validateUrl(url: string): { valid: boolean; error?: string } {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { valid: false, error: "Invalid URL format" };
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    return { valid: false, error: "Only HTTP and HTTPS protocols are allowed" };
  }

  const hostname = parsed.hostname;

  if (isPrivateIp(hostname)) {
    logger.warn({ url, hostname }, "Blocked private IP address");
    return { valid: false, error: "Private IP addresses are not allowed" };
  }

  if (isMetadataEndpoint(hostname)) {
    logger.warn({ url, hostname }, "Blocked metadata endpoint");
    return { valid: false, error: "Metadata endpoints are not allowed" };
  }

  if (hostname === "localhost" || hostname.endsWith(".local")) {
    return { valid: false, error: "Localhost and .local domains are not allowed" };
  }

  return { valid: true };
}

export async function resolveAndValidateUrl(url: string): Promise<{ valid: boolean; error?: string; ip?: string }> {
  const initial = validateUrl(url);
  if (!initial.valid) return initial;

  try {
    const dns = await import("dns/promises");
    const addresses = await dns.resolve4(new URL(url).hostname);
    for (const ip of addresses) {
      if (isPrivateIp(ip)) {
        logger.warn({ url, ip }, "Blocked private IP after DNS resolution");
        return { valid: false, error: "URL resolves to private IP address", ip };
      }
    }
    return { valid: true, ip: addresses[0] };
  } catch {
    return { valid: false, error: "Failed to resolve hostname" };
  }
}

import { logger } from "../logger.js";

const PRIVATE_IP_RANGES = [
  /^0\./,
  /^10\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^127\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2[0-9]|3[0-1])\./,
  /^192\.168\./,
];

const PRIVATE_IPV6_RANGES = [
  /^::$/,
  /^::1$/,
  /^fe[89ab][0-9a-f]?:/i,
  /^fc[0-9a-f]{2}:/i,
  /^fd[0-9a-f]{2}:/i,
];

const METADATA_HOSTS = [
  "169.254.169.254",
  "metadata.google.internal",
  "metadata.azure.com",
];

function stripBrackets(hostname: string): string {
  if (hostname.startsWith("[") && hostname.endsWith("]")) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function extractMappedIpv4(ipv6: string): string | null {
  const lower = ipv6.toLowerCase();
  const dottedMatch = lower.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dottedMatch) return dottedMatch[1];

  const hexMatch = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMatch) {
    const high = parseInt(hexMatch[1], 16);
    const low = parseInt(hexMatch[2], 16);
    return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
  }

  return null;
}

export function isPrivateIp(hostname: string): boolean {
  const normalized = stripBrackets(hostname.trim()).toLowerCase();
  if (!normalized) return true;

  if (normalized.startsWith("::ffff:")) {
    const mapped = extractMappedIpv4(normalized);
    if (!mapped) return true;
    return PRIVATE_IP_RANGES.some((range) => range.test(mapped));
  }

  return (
    PRIVATE_IP_RANGES.some((range) => range.test(normalized)) ||
    PRIVATE_IPV6_RANGES.some((range) => range.test(normalized))
  );
}

export function isMetadataEndpoint(hostname: string): boolean {
  const normalized = stripBrackets(hostname.trim()).toLowerCase();
  return METADATA_HOSTS.includes(normalized);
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

  const hostname = stripBrackets(parsed.hostname);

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

  const hostname = stripBrackets(new URL(url).hostname);
  const net = await import("net");
  if (net.isIP(hostname) !== 0) {
    if (isPrivateIp(hostname)) {
      logger.warn({ url, ip: hostname }, "Blocked private IP literal");
      return { valid: false, error: "Private IP addresses are not allowed", ip: hostname };
    }
    return { valid: true, ip: hostname };
  }

  try {
    const dns = await import("dns/promises");
    const [ipv4Result, ipv6Result] = await Promise.allSettled([
      dns.resolve4(hostname),
      dns.resolve6(hostname),
    ]);

    const addresses: string[] = [
      ...(ipv4Result.status === "fulfilled" ? ipv4Result.value : []),
      ...(ipv6Result.status === "fulfilled" ? ipv6Result.value : []),
    ];

    if (addresses.length === 0) {
      return { valid: false, error: "Failed to resolve hostname" };
    }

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

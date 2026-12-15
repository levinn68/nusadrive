/**
 * Safe environment variable helpers for NUSADRIVE.
 * Server-only secrets are never referenced in client-exposed functions.
 */

const BLOCKED_METADATA_HOSTS = new Set([
  "metadata.google.internal",
  "metadata.goog",
  "169.254.169.254",
  "100.100.100.200",
  "0.0.0.0",
  "localhost",
  "127.0.0.1",
  "::1",
  "[::1]",
  "::",
  "[::]",
]);

function isPrivateOrMetadataHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (BLOCKED_METADATA_HOSTS.has(lower) || lower.endsWith(".internal") || lower.endsWith(".local")) {
    return true;
  }

  // Block IPv4 link-local (169.254.0.0/16), loopback (127.0.0.0/8), and RFC1918 private ranges
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }

  // Block IPv6 link-local / unique local
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) {
    return true;
  }

  return false;
}

/**
 * Validates external provider URLs (OSRM, Nominatim) against SSRF / cloud metadata targets.
 */
export function isSafeExternalProviderUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrMetadataHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function parseExternalProviderUrl(raw: string | undefined, fallback: string): string {
  const candidate = (raw?.trim() || fallback).replace(/\/+$/, "");
  if (isSafeExternalProviderUrl(candidate)) {
    return candidate;
  }
  return fallback;
}

export function getPublicSupabaseConfig(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function isSupabaseConfigured(): boolean {
  return getPublicSupabaseConfig() !== null;
}

export function getPublicCesiumIonToken(): string | null {
  const token = process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN?.trim();
  return token ? token : null;
}

export function getPublicGoogleMapsKey(): string | null {
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();
  return key ? key : null;
}

export function getServerGoogleMapsKey(): string | null {
  const key = process.env.GOOGLE_MAPS_SERVER_KEY?.trim();
  return key ? key : null;
}

export function getRoutingBaseUrl(): string {
  return parseExternalProviderUrl(process.env.ROUTING_BASE_URL, "https://router.project-osrm.org");
}

export function getGeocodingBaseUrl(): string {
  return parseExternalProviderUrl(
    process.env.GEOCODING_BASE_URL,
    "https://nominatim.openstreetmap.org"
  );
}

/**
 * Internal Rust sidecar engine URL. Explicitly permits localhost / private network hosts
 * while still blocking cloud metadata endpoints (169.254.169.254, metadata.google.internal).
 */
export function getRustEngineConfig(): { url: string; token: string | null } | null {
  const rawUrl = process.env.RUST_ENGINE_URL?.trim();
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === "169.254.169.254" ||
      host === "100.100.100.200" ||
      host === "metadata.google.internal" ||
      host === "metadata.goog"
    ) {
      return null;
    }
    const token = process.env.RUST_ENGINE_TOKEN?.trim() || null;
    return { url: rawUrl.replace(/\/+$/, ""), token };
  } catch {
    return null;
  }
}

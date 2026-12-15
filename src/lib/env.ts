/**
 * Safe environment variable helpers for NUSADRIVE.
 * Server-only secrets are never referenced in client-exposed functions.
 */

function parseHttpUrl(raw: string | undefined, fallback: string): string {
  const candidate = (raw?.trim() || fallback).replace(/\/+$/, "");
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return candidate;
    }
  } catch {
    // Fall back to safe default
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
  return parseHttpUrl(process.env.ROUTING_BASE_URL, "https://router.project-osrm.org");
}

export function getGeocodingBaseUrl(): string {
  return parseHttpUrl(process.env.GEOCODING_BASE_URL, "https://nominatim.openstreetmap.org");
}

export function getRustEngineConfig(): { url: string; token: string | null } | null {
  const rawUrl = process.env.RUST_ENGINE_URL?.trim();
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const token = process.env.RUST_ENGINE_TOKEN?.trim() || null;
    return { url: rawUrl.replace(/\/+$/, ""), token };
  } catch {
    return null;
  }
}

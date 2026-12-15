/**
 * Safe environment variable helpers for NUSADRIVE.
 * Server-only secrets are never referenced in client-exposed functions.
 */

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
  return (process.env.ROUTING_BASE_URL?.trim() || "https://router.project-osrm.org").replace(
    /\/+$/,
    ""
  );
}

export function getGeocodingBaseUrl(): string {
  return (process.env.GEOCODING_BASE_URL?.trim() || "https://nominatim.openstreetmap.org").replace(
    /\/+$/,
    ""
  );
}

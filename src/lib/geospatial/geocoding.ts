import { getGeocodingBaseUrl } from "@/lib/env";
import type { GeocodingProvider, PlaceResult } from "@/lib/geospatial/types";

interface NominatimItem {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  type?: string;
  class?: string;
  boundingbox?: [string, string, string, string];
  address?: {
    country_code?: string;
    road?: string;
    suburb?: string;
    city?: string;
    town?: string;
    village?: string;
  };
}

interface CacheEntry {
  expiresAt: number;
  results: PlaceResult[];
}

interface ReverseCacheEntry {
  expiresAt: number;
  result: PlaceResult | null;
}

const CACHE_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 100;
const searchCache = new Map<string, CacheEntry>();
const reverseCache = new Map<string, ReverseCacheEntry>();

export class GeocodingError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 502,
    public readonly provider: string = "nominatim"
  ) {
    super(message);
    this.name = "GeocodingError";
  }
}

export class NominatimGeocodingProvider implements GeocodingProvider {
  readonly name = "OpenStreetMap Nominatim";
  readonly attribution = "© OpenStreetMap contributors";

  constructor(private readonly baseUrl: string = getGeocodingBaseUrl()) {}

  async searchPlaces(query: string, limit = 6): Promise<PlaceResult[]> {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const clampedLimit = Math.min(Math.max(1, limit), 10);
    const cacheKey = `${this.baseUrl}|${trimmed.toLowerCase()}|${clampedLimit}`;
    const now = Date.now();
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.results;
    }

    const url = new URL(`${this.baseUrl}/search`);
    url.searchParams.set("q", trimmed);
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");
    url.searchParams.set("limit", String(clampedLimit));

    let lastError: GeocodingError | null = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      try {
        const response = await fetch(url.toString(), {
          method: "GET",
          headers: {
            Accept: "application/json",
            "User-Agent": "NUSADRIVE/1.0 (https://github.com/levinn68/nusadrive)",
          },
          signal: controller.signal,
          cache: "no-store",
        });

        if (!response.ok) {
          const isRetryable = response.status >= 502 && response.status <= 504;
          lastError = new GeocodingError(
            `Geocoding provider returned HTTP ${response.status}.`,
            response.status === 429 ? 429 : 502,
            this.name
          );
          if (isRetryable && attempt === 0) {
            await new Promise((r) => setTimeout(r, 350));
            continue;
          }
          throw lastError;
        }

        const raw = (await response.json()) as unknown;
        if (!Array.isArray(raw)) {
          throw new GeocodingError(
            "Geocoding provider returned an invalid payload.",
            502,
            this.name
          );
        }

        const results = raw
          .map((entry): PlaceResult | null => {
            const item = entry as NominatimItem;
            const lat = Number(item.lat);
            const lng = Number(item.lon);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

            const parts = (item.display_name || "").split(",").map((s) => s.trim());
            const shortName = item.name?.trim() || parts[0] || trimmed;

            let boundingBox: [number, number, number, number] | undefined;
            if (Array.isArray(item.boundingbox) && item.boundingbox.length === 4) {
              const [south, north, west, east] = item.boundingbox.map(Number);
              if ([south, west, north, east].every(Number.isFinite)) {
                boundingBox = [south, west, north, east];
              }
            }

            return {
              id: `osm-${item.place_id}`,
              name: shortName,
              formattedAddress: item.display_name || shortName,
              lat,
              lng,
              category: item.type || item.class,
              countryCode: item.address?.country_code?.toUpperCase(),
              boundingBox,
              provider: this.name,
              attribution: this.attribution,
            };
          })
          .filter((place): place is PlaceResult => place !== null);

        if (searchCache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = searchCache.keys().next().value;
          if (oldestKey) searchCache.delete(oldestKey);
        }
        searchCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, results });
        return results;
      } catch (error) {
        if (error instanceof GeocodingError) {
          lastError = error;
          if (attempt === 0 && error.statusCode === 502) continue;
          throw error;
        }
        if (error instanceof Error && error.name === "AbortError") {
          throw new GeocodingError(
            "Place search timed out while contacting provider.",
            504,
            this.name
          );
        }
        throw new GeocodingError("Unable to reach the geocoding service.", 502, this.name);
      } finally {
        clearTimeout(timeout);
      }
    }

    throw lastError ?? new GeocodingError("Unable to reach the geocoding service.", 502, this.name);
  }

  async reverseGeocode(lat: number, lng: number): Promise<PlaceResult | null> {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new GeocodingError("Coordinates must be finite numbers.", 400, this.name);
    }

    const cacheKey = `${this.baseUrl}|${lat.toFixed(4)},${lng.toFixed(4)}`;
    const now = Date.now();
    const cached = reverseCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.result;
    }

    const url = new URL(`${this.baseUrl}/reverse`);
    url.searchParams.set("lat", lat.toFixed(6));
    url.searchParams.set("lon", lng.toFixed(6));
    url.searchParams.set("format", "jsonv2");
    url.searchParams.set("addressdetails", "1");

    let lastError: GeocodingError | null = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      try {
        const response = await fetch(url.toString(), {
          method: "GET",
          headers: {
            Accept: "application/json",
            "User-Agent": "NUSADRIVE/1.0 (https://github.com/levinn68/nusadrive)",
          },
          signal: controller.signal,
          cache: "no-store",
        });

        if (!response.ok) {
          const isRetryable = response.status >= 502 && response.status <= 504;
          lastError = new GeocodingError(
            `Reverse geocoding provider returned HTTP ${response.status}.`,
            response.status === 429 ? 429 : 502,
            this.name
          );
          if (isRetryable && attempt === 0) {
            await new Promise((r) => setTimeout(r, 350));
            continue;
          }
          throw lastError;
        }

        const item = (await response.json()) as NominatimItem & { error?: string };
        if (item.error) {
          reverseCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, result: null });
          return null;
        }

        const resolvedLat = Number(item.lat ?? lat);
        const resolvedLng = Number(item.lon ?? lng);
        const parts = (item.display_name || "").split(",").map((s) => s.trim());
        const shortName =
          item.name?.trim() ||
          item.address?.road ||
          item.address?.suburb ||
          item.address?.city ||
          parts[0] ||
          `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

        const result: PlaceResult = {
          id: `osm-rev-${item.place_id ?? `${lat.toFixed(4)}-${lng.toFixed(4)}`}`,
          name: shortName,
          formattedAddress: item.display_name || shortName,
          lat: Number.isFinite(resolvedLat) ? resolvedLat : lat,
          lng: Number.isFinite(resolvedLng) ? resolvedLng : lng,
          category: item.type || item.class,
          countryCode: item.address?.country_code?.toUpperCase(),
          provider: this.name,
          attribution: this.attribution,
        };

        if (reverseCache.size >= MAX_CACHE_ENTRIES) {
          const oldestKey = reverseCache.keys().next().value;
          if (oldestKey) reverseCache.delete(oldestKey);
        }
        reverseCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, result });
        return result;
      } catch (error) {
        if (error instanceof GeocodingError) {
          lastError = error;
          if (attempt === 0 && error.statusCode === 502) continue;
          throw error;
        }
        if (error instanceof Error && error.name === "AbortError") {
          throw new GeocodingError(
            "Reverse geocoding timed out while contacting provider.",
            504,
            this.name
          );
        }
        throw new GeocodingError("Unable to reach the reverse geocoding service.", 502, this.name);
      } finally {
        clearTimeout(timeout);
      }
    }

    throw (
      lastError ??
      new GeocodingError("Unable to reach the reverse geocoding service.", 502, this.name)
    );
  }
}

export function createGeocodingProvider(): GeocodingProvider {
  return new NominatimGeocodingProvider();
}

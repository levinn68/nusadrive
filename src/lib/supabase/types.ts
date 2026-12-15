export type TransportMode = "car" | "motorcycle" | "bus" | "walking" | "cycling";
export type CameraPreset = "cockpit" | "chase" | "follow" | "aerial" | "free";
export type SimulationMode = "kinematic" | "linear";
export type PreferredImagery = "auto" | "photorealistic-3d" | "street-level";
export type ImageryMode = "photorealistic-3d" | "street-level" | "fallback";
export type UnitSystem = "metric" | "imperial";
export type PlaybackRate = 0.5 | 1 | 2 | 4;
export type SessionStatus = "started" | "paused" | "completed" | "abandoned";

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface ProfileRow {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserPreferencesRow {
  user_id: string;
  preferred_transport: TransportMode;
  preferred_camera: CameraPreset;
  preferred_imagery: PreferredImagery;
  simulation_mode: SimulationMode;
  playback_rate: number;
  units: UnitSystem;
  created_at: string;
  updated_at: string;
}

export interface SavedRouteRow {
  id: string;
  user_id: string;
  name: string;
  origin_name: string;
  origin_location: unknown;
  destination_name: string;
  destination_location: unknown;
  travel_mode: TransportMode;
  distance_meters: number;
  duration_seconds: number;
  route_geojson: {
    type: "LineString";
    coordinates: [number, number][];
  };
  provider: string;
  attribution: string;
  is_public: boolean;
  created_at: string;
  updated_at: string;
}

export interface SimulationSessionRow {
  id: string;
  user_id: string;
  saved_route_id: string | null;
  status: SessionStatus;
  progress: number;
  elapsed_seconds: number;
  camera_mode: CameraPreset;
  simulation_mode: SimulationMode;
  imagery_mode: ImageryMode;
  started_at: string;
  finished_at: string | null;
}

export interface RecentSearchRow {
  id: string;
  user_id: string;
  query: string;
  place_name: string;
  formatted_address: string | null;
  location: unknown;
  created_at: string;
}

/**
 * Formats a lat/lng pair into PostGIS EWKT suitable for extensions.geography(point, 4326).
 */
export function toPostgisPoint(point: GeoPoint): string {
  return `SRID=4326;POINT(${point.lng} ${point.lat})`;
}

/**
 * Parses a PostGIS geography point returned by PostgREST (GeoJSON object, EWKT string, or EWKB hex string).
 */
export function parsePostgisPoint(value: unknown): GeoPoint | null {
  if (!value) return null;

  if (typeof value === "object" && value !== null) {
    const obj = value as { type?: string; coordinates?: unknown };
    if (
      obj.type === "Point" &&
      Array.isArray(obj.coordinates) &&
      obj.coordinates.length >= 2 &&
      typeof obj.coordinates[0] === "number" &&
      typeof obj.coordinates[1] === "number"
    ) {
      return { lng: obj.coordinates[0], lat: obj.coordinates[1] };
    }
  }

  if (typeof value !== "string") return null;

  // Handle EWKT / WKT: "SRID=4326;POINT(106.827 -6.175)" or "POINT(106.827 -6.175)"
  const wktMatch = value.match(/POINT\s*\(\s*([-+]?\d*\.?\d+)\s+([-+]?\d*\.?\d+)\s*\)/i);
  if (wktMatch) {
    const lng = Number(wktMatch[1]);
    const lat = Number(wktMatch[2]);
    if (Number.isFinite(lng) && Number.isFinite(lat)) {
      return { lng, lat };
    }
  }

  // Handle EWKB hex (standard PostGIS output for geography(Point, 4326))
  // Little-endian (01) + type 01000020 (Point with SRID) + SRID E6100000 (4326) + 8-byte double X (lng) + 8-byte double Y (lat)
  const hex = value.trim();
  if (/^[0-9a-fA-F]+$/.test(hex) && hex.length >= 42) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    const view = new DataView(bytes.buffer);
    const littleEndian = view.getUint8(0) === 1;
    const geomType = view.getUint32(1, littleEndian);
    const hasSrid = (geomType & 0x20000000) !== 0;
    const baseType = geomType & 0x000000ff;
    if (baseType === 1) {
      const offset = hasSrid ? 9 : 5;
      if (bytes.length >= offset + 16) {
        const lng = view.getFloat64(offset, littleEndian);
        const lat = view.getFloat64(offset + 8, littleEndian);
        if (Number.isFinite(lng) && Number.isFinite(lat)) {
          return { lng, lat };
        }
      }
    }
  }

  return null;
}

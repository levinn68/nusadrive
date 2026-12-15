import { getRoutingBaseUrl } from "@/lib/env";
import { processRouteWithRust } from "@/lib/geospatial/rust-client";
import type {
  NormalizedRoute,
  RouteCalculationResult,
  RouteIntelligence,
  RouteManeuver,
  RoutingProvider,
} from "@/lib/geospatial/types";
import type { GeoPoint, TransportMode } from "@/lib/supabase/types";

interface OsrmStep {
  distance: number;
  duration: number;
  name?: string;
  maneuver?: {
    type?: string;
    modifier?: string;
    location?: [number, number];
  };
}

interface OsrmLeg {
  summary?: string;
  distance: number;
  duration: number;
  steps?: OsrmStep[];
}

interface OsrmRoute {
  distance: number;
  duration: number;
  geometry?: {
    type?: string;
    coordinates?: [number, number][];
  };
  legs?: OsrmLeg[];
}

interface OsrmResponse {
  code?: string;
  message?: string;
  routes?: OsrmRoute[];
}

export class RoutingError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 502,
    public readonly provider: string = "osrm"
  ) {
    super(message);
    this.name = "RoutingError";
  }
}

function mapTravelModeToOsrmProfile(mode: TransportMode): {
  profile: "driving" | "cycling" | "foot";
  warning?: string;
} {
  switch (mode) {
    case "cycling":
      return { profile: "cycling" };
    case "walking":
      return { profile: "foot" };
    case "motorcycle":
      return {
        profile: "driving",
        warning:
          "Public OSRM does not offer a dedicated motorcycle profile; road geometry uses the driving network.",
      };
    case "bus":
      return {
        profile: "driving",
        warning:
          "Public OSRM does not offer a dedicated transit/bus profile; road geometry uses the driving network.",
      };
    case "car":
    default:
      return { profile: "driving" };
  }
}

function formatManeuverInstruction(step: OsrmStep): string {
  const type = step.maneuver?.type ?? "continue";
  const modifier = step.maneuver?.modifier;
  const road = step.name?.trim();
  const roadSuffix = road ? ` onto ${road}` : "";

  switch (type) {
    case "depart":
      return road ? `Depart on ${road}` : "Depart toward route";
    case "arrive":
      return road ? `Arrive at destination via ${road}` : "Arrive at destination";
    case "turn":
      return `Turn ${modifier || "ahead"}${roadSuffix}`;
    case "new name":
      return road ? `Continue onto ${road}` : "Continue straight";
    case "merge":
      return `Merge ${modifier || ""}${roadSuffix}`.replace(/\s+/g, " ").trim();
    case "on ramp":
    case "off ramp":
      return `Take the ramp${modifier ? ` (${modifier})` : ""}${roadSuffix}`;
    case "fork":
      return `Keep ${modifier || "straight"} at the fork${roadSuffix}`;
    case "roundabout":
    case "rotary":
      return `Enter the roundabout${roadSuffix}`;
    case "end of road":
      return `At end of road, turn ${modifier || "ahead"}${roadSuffix}`;
    default:
      return modifier ? `Continue ${modifier}${roadSuffix}` : `Continue${roadSuffix}`;
  }
}

function normalizeOsrmRoute(
  raw: OsrmRoute,
  index: number,
  origin: GeoPoint,
  destination: GeoPoint,
  travelMode: TransportMode,
  provider: string,
  attribution: string,
  baseWarnings: string[]
): NormalizedRoute | null {
  const coords = raw.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    return null;
  }

  const validCoords = coords.filter(
    (pt): pt is [number, number] =>
      Array.isArray(pt) &&
      pt.length >= 2 &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1]) &&
      Math.abs(pt[0]) <= 180 &&
      Math.abs(pt[1]) <= 90
  );

  if (validCoords.length < 2) {
    return null;
  }

  const maneuvers: RouteManeuver[] = [];
  let cumulativeDistance = 0;

  for (const leg of raw.legs ?? []) {
    for (const step of leg.steps ?? []) {
      const loc = step.maneuver?.location;
      maneuvers.push({
        index: maneuvers.length,
        instruction: formatManeuverInstruction(step),
        roadName: step.name?.trim() || "Unnamed road",
        maneuverType: step.maneuver?.type || "continue",
        modifier: step.maneuver?.modifier,
        distanceMeters: Math.max(0, Number(step.distance) || 0),
        durationSeconds: Math.max(0, Number(step.duration) || 0),
        cumulativeDistanceMeters: cumulativeDistance,
        location:
          Array.isArray(loc) && loc.length >= 2
            ? { lng: loc[0], lat: loc[1] }
            : { lng: validCoords[0][0], lat: validCoords[0][1] },
      });
      cumulativeDistance += Math.max(0, Number(step.distance) || 0);
    }
  }

  const legSummary = raw.legs?.[0]?.summary?.trim();
  const routeName = legSummary
    ? `Via ${legSummary}`
    : index === 0
      ? "Primary Road Route"
      : `Alternative Route ${index}`;

  return {
    id: `osrm-${travelMode}-${index}-${Math.round(raw.distance)}`,
    name: routeName,
    travelMode,
    distanceMeters: Math.max(0, Number(raw.distance) || 0),
    durationSeconds: Math.max(0, Number(raw.duration) || 0),
    geometry: {
      type: "LineString",
      coordinates: validCoords,
    },
    origin,
    destination,
    maneuvers,
    provider,
    attribution,
    warnings: [...baseWarnings],
  };
}

export class OsrmRoutingProvider implements RoutingProvider {
  readonly name = "OSRM OpenStreetMap Routing";
  readonly attribution = "Routing by OSRM · Map data © OpenStreetMap contributors";

  constructor(private readonly baseUrl: string = getRoutingBaseUrl()) {}

  async calculateRoute(params: {
    origin: GeoPoint;
    destination: GeoPoint;
    travelMode: TransportMode;
    alternatives?: boolean;
  }): Promise<RouteCalculationResult> {
    const { origin, destination, travelMode, alternatives = true } = params;
    const { profile, warning } = mapTravelModeToOsrmProfile(travelMode);
    const warnings = warning ? [warning] : [];

    const coordsPath = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;
    const url = new URL(`${this.baseUrl}/route/v1/${profile}/${coordsPath}`);
    url.searchParams.set("overview", "full");
    url.searchParams.set("geometries", "geojson");
    url.searchParams.set("steps", "true");
    url.searchParams.set("alternatives", alternatives ? "true" : "false");

    let payload: OsrmResponse = {};

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);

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

        payload = (await response.json().catch(() => ({}))) as OsrmResponse;

        if (!response.ok) {
          if (payload.code === "NoRoute" || payload.code === "NoSegment") {
            throw new RoutingError(
              "No drivable road route was found between those two locations.",
              404,
              this.name
            );
          }
          if (response.status >= 502 && response.status <= 504 && attempt === 0) {
            await new Promise((r) => setTimeout(r, 350));
            continue;
          }
          throw new RoutingError(
            payload.message || `Routing provider returned HTTP ${response.status}.`,
            response.status === 429 ? 429 : 502,
            this.name
          );
        }
        break;
      } catch (error) {
        if (error instanceof RoutingError) throw error;
        if (error instanceof Error && error.name === "AbortError") {
          throw new RoutingError(
            "Route calculation timed out while contacting provider.",
            504,
            this.name
          );
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        throw new RoutingError("Unable to reach the routing service.", 502, this.name);
      } finally {
        clearTimeout(timeout);
      }
    }

    if (payload.code !== "Ok" || !Array.isArray(payload.routes) || payload.routes.length === 0) {
      throw new RoutingError(
        payload.message || "No road route found between the selected points.",
        404,
        this.name
      );
    }

    const normalized = payload.routes
      .map((route, idx) =>
        normalizeOsrmRoute(
          route,
          idx,
          origin,
          destination,
          travelMode,
          this.name,
          this.attribution,
          warnings
        )
      )
      .filter((item): item is NormalizedRoute => item !== null);

    if (normalized.length === 0) {
      throw new RoutingError("Routing provider returned unusable route geometry.", 502, this.name);
    }

    // Offload primary route geometry validation, continuity analysis & LOD simplification to Rust
    let processingEngine: "rust" | "typescript-fallback" = "typescript-fallback";
    let processingTimeMs: number | undefined;
    let intelligence: RouteIntelligence | undefined;
    const primary = normalized[0];
    const epsilon = primary.geometry.coordinates.length > 1500 ? 0.00003 : undefined;
    const rustProcessed = await processRouteWithRust(primary.geometry.coordinates, epsilon);

    if (rustProcessed) {
      processingEngine = "rust";
      processingTimeMs = rustProcessed.processingTimeMs;
      intelligence = {
        continuity: rustProcessed.summary.continuity,
        sharpTurnCount: rustProcessed.summary.sharpTurnCount,
        originalVertexCount: rustProcessed.summary.originalVertexCount,
        simplifiedVertexCount: rustProcessed.summary.simplifiedVertexCount,
      };
      if (rustProcessed.summary.simplifiedCoordinates.length >= 2) {
        primary.geometry.coordinates = rustProcessed.summary.simplifiedCoordinates;
      }
    }

    return {
      primary,
      alternatives: normalized.slice(1),
      provider: this.name,
      attribution: this.attribution,
      warnings,
      processingEngine,
      processingTimeMs,
      intelligence,
    };
  }
}

export function createRoutingProvider(): RoutingProvider {
  return new OsrmRoutingProvider();
}

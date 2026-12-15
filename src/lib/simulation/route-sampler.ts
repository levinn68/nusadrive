import type { RoutePoint, RouteSample } from "@/lib/simulation/types";

const EARTH_RADIUS_METERS = 6_371_008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function isValidRoutePoint(point: unknown): point is RoutePoint {
  if (!point || typeof point !== "object") return false;
  const p = point as RoutePoint;
  return (
    typeof p.lat === "number" &&
    typeof p.lng === "number" &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    p.lat >= -90 &&
    p.lat <= 90 &&
    p.lng >= -180 &&
    p.lng <= 180
  );
}

/**
 * Great-circle Haversine distance in meters between two WGS84 coordinates.
 */
export function haversineDistanceMeters(a: RoutePoint, b: RoutePoint): number {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = normalizeDeltaLongitude(b.lng - a.lng) * DEG_TO_RAD;

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const clamped = Math.min(1, Math.max(0, h));
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(clamped));
}

/**
 * Normalizes a longitude delta into [-180, 180] for shortest-path antimeridian crossings.
 */
export function normalizeDeltaLongitude(deltaLng: number): number {
  let d = deltaLng;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/**
 * Normalizes longitude into [-180, 180].
 */
export function normalizeLongitude(lng: number): number {
  let result = ((lng + 180) % 360 + 360) % 360 - 180;
  if (result === -180 && lng > 0) result = 180;
  return result;
}

/**
 * Forward azimuth (bearing) in degrees [0, 360) from point a to point b.
 */
export function computeBearingDegrees(a: RoutePoint, b: RoutePoint): number {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLng = normalizeDeltaLongitude(b.lng - a.lng) * DEG_TO_RAD;

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) {
    return 0;
  }
  const bearing = Math.atan2(y, x) * RAD_TO_DEG;
  return ((bearing % 360) + 360) % 360;
}

/**
 * Converts GeoJSON LineString coordinates ([lng, lat][]) to validated RoutePoint[].
 */
export function geoJsonToRoutePoints(coordinates: [number, number][]): RoutePoint[] {
  const points: RoutePoint[] = [];
  for (const coord of coordinates) {
    if (!Array.isArray(coord) || coord.length < 2) continue;
    const candidate: RoutePoint = { lng: coord[0], lat: coord[1] };
    if (isValidRoutePoint(candidate)) {
      points.push(candidate);
    }
  }
  return points;
}

/**
 * Cumulative geodesic route sampler.
 * Safely handles empty, single-point, duplicate consecutive points, zero-length routes,
 * non-finite inputs, out-of-range progress/distances, and dateline crossings.
 */
export class RouteSampler {
  private readonly points: RoutePoint[];
  private readonly cumulativeMeters: number[];
  private readonly segmentBearings: number[];
  public readonly totalDistanceMeters: number;

  constructor(rawPoints: RoutePoint[]) {
    const valid = rawPoints.filter(isValidRoutePoint);
    const deduped: RoutePoint[] = [];

    for (const pt of valid) {
      const prev = deduped[deduped.length - 1];
      if (!prev || haversineDistanceMeters(prev, pt) > 0.01) {
        deduped.push(pt);
      }
    }

    // Preserve a single point if all input points collapsed to the exact same location
    if (deduped.length === 0 && valid.length > 0) {
      deduped.push(valid[0]);
    }

    this.points = deduped;
    this.cumulativeMeters = [0];
    this.segmentBearings = [];

    let total = 0;
    for (let i = 1; i < this.points.length; i += 1) {
      const segDist = haversineDistanceMeters(this.points[i - 1], this.points[i]);
      total += segDist;
      this.cumulativeMeters.push(total);
      this.segmentBearings.push(computeBearingDegrees(this.points[i - 1], this.points[i]));
    }

    this.totalDistanceMeters = total;
  }

  get pointCount(): number {
    return this.points.length;
  }

  get isEmpty(): boolean {
    return this.points.length === 0;
  }

  sampleAtProgress(rawProgress: number): RouteSample | null {
    if (this.points.length === 0) return null;
    const clampedProgress = Number.isFinite(rawProgress)
      ? Math.min(1, Math.max(0, rawProgress))
      : 0;
    return this.sampleAtDistance(clampedProgress * this.totalDistanceMeters);
  }

  sampleAtDistance(rawDistanceMeters: number): RouteSample | null {
    if (this.points.length === 0) return null;

    if (this.points.length === 1 || this.totalDistanceMeters <= 0) {
      return {
        position: { ...this.points[0] },
        headingDegrees: 0,
        distanceMeters: 0,
        totalDistanceMeters: 0,
        progress: this.points.length === 1 && Number.isFinite(rawDistanceMeters) && rawDistanceMeters > 0 ? 1 : 0,
        segmentIndex: 0,
      };
    }

    const distance = Number.isFinite(rawDistanceMeters)
      ? Math.min(this.totalDistanceMeters, Math.max(0, rawDistanceMeters))
      : 0;

    // Binary search for segment containing distance
    let low = 0;
    let high = this.cumulativeMeters.length - 2;
    let segIdx = 0;

    while (low <= high) {
      const mid = (low + high) >> 1;
      const startDist = this.cumulativeMeters[mid];
      const endDist = this.cumulativeMeters[mid + 1];
      if (distance < startDist) {
        high = mid - 1;
      } else if (distance > endDist) {
        low = mid + 1;
      } else {
        segIdx = mid;
        break;
      }
    }

    if (distance >= this.totalDistanceMeters) {
      segIdx = this.points.length - 2;
    }

    const startPoint = this.points[segIdx];
    const endPoint = this.points[segIdx + 1];
    const startDist = this.cumulativeMeters[segIdx];
    const segLen = this.cumulativeMeters[segIdx + 1] - startDist;
    const t = segLen > 0 ? Math.min(1, Math.max(0, (distance - startDist) / segLen)) : 0;

    const deltaLng = normalizeDeltaLongitude(endPoint.lng - startPoint.lng);
    const lat = startPoint.lat + (endPoint.lat - startPoint.lat) * t;
    const lng = normalizeLongitude(startPoint.lng + deltaLng * t);

    return {
      position: { lat, lng },
      headingDegrees: this.segmentBearings[segIdx] ?? 0,
      distanceMeters: distance,
      totalDistanceMeters: this.totalDistanceMeters,
      progress: distance / this.totalDistanceMeters,
      segmentIndex: segIdx,
    };
  }
}

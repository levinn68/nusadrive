import { describe, expect, it } from "vitest";
import {
  computeBearingDegrees,
  geoJsonToRoutePoints,
  haversineDistanceMeters,
  normalizeDeltaLongitude,
  RouteSampler,
} from "@/lib/simulation/route-sampler";

describe("RouteSampler & Geodesic Math", () => {
  it("computes accurate Haversine distance between Jakarta landmarks", () => {
    const monas = { lat: -6.1754, lng: 106.8272 };
    const bundaranHi = { lat: -6.195, lng: 106.823 };
    const dist = haversineDistanceMeters(monas, bundaranHi);
    expect(dist).toBeGreaterThan(2150);
    expect(dist).toBeLessThan(2300);
  });

  it("computes cardinal bearings accurately", () => {
    const north = computeBearingDegrees({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    const east = computeBearingDegrees({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
    const south = computeBearingDegrees({ lat: 1, lng: 0 }, { lat: 0, lng: 0 });
    const west = computeBearingDegrees({ lat: 0, lng: 1 }, { lat: 0, lng: 0 });

    expect(north).toBeCloseTo(0, 1);
    expect(east).toBeCloseTo(90, 1);
    expect(south).toBeCloseTo(180, 1);
    expect(west).toBeCloseTo(270, 1);
  });

  it("handles empty, single-point, duplicate, and invalid coordinates safely", () => {
    const empty = new RouteSampler([]);
    expect(empty.isEmpty).toBe(true);
    expect(empty.sampleAtProgress(0.5)).toBeNull();

    const single = new RouteSampler([{ lat: -6.2, lng: 106.8 }]);
    expect(single.pointCount).toBe(1);
    expect(single.totalDistanceMeters).toBe(0);
    expect(single.sampleAtProgress(0.5)?.position).toEqual({ lat: -6.2, lng: 106.8 });

    const duplicates = new RouteSampler([
      { lat: -6.2, lng: 106.8 },
      { lat: -6.2, lng: 106.8 },
      { lat: Number.NaN, lng: 106.8 },
      { lat: 95, lng: 106.8 },
    ]);
    expect(duplicates.pointCount).toBe(1);
    expect(duplicates.totalDistanceMeters).toBe(0);
  });

  it("clamps out-of-range progress and distance values", () => {
    const sampler = new RouteSampler([
      { lat: 0, lng: 0 },
      { lat: 0, lng: 0.01 },
      { lat: 0, lng: 0.02 },
    ]);

    const start = sampler.sampleAtProgress(-5);
    const mid = sampler.sampleAtProgress(0.5);
    const end = sampler.sampleAtProgress(99);

    expect(start?.progress).toBe(0);
    expect(start?.position.lng).toBeCloseTo(0, 5);
    expect(mid?.progress).toBeCloseTo(0.5, 4);
    expect(mid?.position.lng).toBeCloseTo(0.01, 5);
    expect(end?.progress).toBe(1);
    expect(end?.position.lng).toBeCloseTo(0.02, 5);
  });

  it("interpolates shortest path across the antimeridian (dateline)", () => {
    expect(normalizeDeltaLongitude(-358)).toBeCloseTo(2, 5);
    const sampler = new RouteSampler([
      { lat: 0, lng: 179.5 },
      { lat: 0, lng: -179.5 },
    ]);
    const mid = sampler.sampleAtProgress(0.5);
    expect(mid).not.toBeNull();
    expect(Math.abs(mid!.position.lng)).toBeCloseTo(180, 3);
  });

  it("filters invalid GeoJSON coordinates cleanly", () => {
    const pts = geoJsonToRoutePoints([
      [106.8, -6.2],
      [999, -6.2],
      [106.85, -6.21],
    ]);
    expect(pts).toHaveLength(2);
    expect(pts[0]).toEqual({ lat: -6.2, lng: 106.8 });
  });
});

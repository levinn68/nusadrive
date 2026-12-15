import { describe, expect, it, vi, afterEach } from "vitest";
import { isSafeExternalProviderUrl, getRustEngineConfig } from "@/lib/env";
import { formatSpeed } from "@/lib/format";
import { NominatimGeocodingProvider } from "@/lib/geospatial/geocoding";
import type { NormalizedRoute } from "@/lib/geospatial/types";
import {
  estimateVertexCurvatures,
  getKinematicParamsForMode,
  KinematicProfile,
} from "@/lib/simulation/kinematic-profile";
import { PlaybackController } from "@/lib/simulation/playback-controller";
import { geoJsonToRoutePoints, RouteSampler } from "@/lib/simulation/route-sampler";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

function buildCornerRoute(): NormalizedRoute {
  // 500m East -> 90-degree turn North -> 500m North (around Jakarta)
  const coordinates: [number, number][] = [
    [106.82, -6.18],
    [106.8225, -6.18],
    [106.825, -6.18],
    [106.825, -6.1775],
    [106.825, -6.175],
  ];
  return {
    id: "test-corner-route",
    name: "Test Corner Corridor",
    travelMode: "car",
    distanceMeters: 1110,
    durationSeconds: 80,
    geometry: {
      type: "LineString",
      coordinates,
    },
    origin: { lat: -6.18, lng: 106.82 },
    destination: { lat: -6.175, lng: 106.825 },
    maneuvers: [],
    provider: "Test",
    attribution: "Test",
    warnings: [],
  };
}

describe("Phase 3: SSRF & external provider URL hardening", () => {
  it("blocks cloud metadata IPs, private ranges, and credentials in external provider URLs", () => {
    expect(isSafeExternalProviderUrl("http://169.254.169.254/latest/meta-data")).toBe(false);
    expect(isSafeExternalProviderUrl("http://metadata.google.internal/computeMetadata/v1")).toBe(false);
    expect(isSafeExternalProviderUrl("http://127.0.0.1:8080")).toBe(false);
    expect(isSafeExternalProviderUrl("http://10.0.0.5/osrm")).toBe(false);
    expect(isSafeExternalProviderUrl("http://192.168.1.10/nominatim")).toBe(false);
    expect(isSafeExternalProviderUrl("https://user:pass@router.project-osrm.org")).toBe(false);
    expect(isSafeExternalProviderUrl("ftp://router.project-osrm.org")).toBe(false);

    expect(isSafeExternalProviderUrl("https://router.project-osrm.org")).toBe(true);
    expect(isSafeExternalProviderUrl("https://nominatim.openstreetmap.org")).toBe(true);
  });

  it("blocks cloud metadata hosts even for internal Rust engine URL while allowing localhost", () => {
    process.env.RUST_ENGINE_URL = "http://169.254.169.254/latest";
    expect(getRustEngineConfig()).toBeNull();

    process.env.RUST_ENGINE_URL = "http://127.0.0.1:4100/";
    process.env.RUST_ENGINE_TOKEN = "secret-token";
    expect(getRustEngineConfig()).toEqual({
      url: "http://127.0.0.1:4100",
      token: "secret-token",
    });
  });
});

describe("Phase 3: Curvature-constrained kinematic vehicle simulation", () => {
  it("detects high curvature at a 90-degree intersection", () => {
    const pts = geoJsonToRoutePoints(buildCornerRoute().geometry.coordinates);
    const curvatures = estimateVertexCurvatures(pts);
    expect(curvatures[0]).toBe(0);
    expect(curvatures[2]).toBeGreaterThan(0.03); // 90 deg over <= 35m arc
    expect(curvatures[4]).toBe(0);
  });

  it("accelerates from rest, slows down for a 90-degree corner, and brakes to 0 at destination", () => {
    const route = buildCornerRoute();
    const pts = geoJsonToRoutePoints(route.geometry.coordinates);
    const sampler = new RouteSampler(pts);
    const params = getKinematicParamsForMode("car", 15);
    const profile = new KinematicProfile(pts, sampler, params);

    expect(profile.nodes.length).toBeGreaterThan(10);
    expect(profile.nodes[0].speedMps).toBe(0);
    expect(profile.nodes[profile.nodes.length - 1].speedMps).toBe(0);

    const midCornerNode = profile.nodes[Math.floor(profile.nodes.length / 2)];
    expect(profile.maxSpeedMps).toBeGreaterThan(12);
    // Cornering speed at 90-degree bend must be clearly lower than straightaway peak speed
    expect(midCornerNode.speedMps).toBeLessThan(profile.maxSpeedMps - 2.0);
  });

  it("switches cleanly between kinematic and linear modes while preserving progress", () => {
    const controller = new PlaybackController();
    controller.loadRoute(buildCornerRoute());
    controller.play();
    const afterTick = controller.tick(0.5);

    expect(afterTick.simulationMode).toBe("kinematic");
    expect(afterTick.speedMps).toBeGreaterThan(0);
    expect(afterTick.remainingDistanceMeters).toBeLessThan(afterTick.totalDistanceMeters);

    const progressBeforeToggle = afterTick.progress;
    const linearSnap = controller.setSimulationMode("linear");
    expect(linearSnap.simulationMode).toBe("linear");
    expect(Math.abs(linearSnap.progress - progressBeforeToggle)).toBeLessThan(0.02);
    expect(linearSnap.accelerationMps2).toBe(0);
  });

  it("supports all 5 camera presets including cockpit and free orbit", () => {
    const controller = new PlaybackController();
    controller.loadRoute(buildCornerRoute());

    for (const preset of ["cockpit", "chase", "follow", "aerial", "free"] as const) {
      const snap = controller.setCameraPreset(preset);
      expect(snap.cameraPreset).toBe(preset);
    }
  });

  it("formats speedometer values accurately for metric and imperial units", () => {
    expect(formatSpeed(0, "metric")).toBe("0 km/h");
    expect(formatSpeed(10, "metric")).toBe("36 km/h");
    expect(formatSpeed(10, "imperial")).toBe("22 mph");
  });
});

describe("Phase 3: Reverse geocoding provider", () => {
  it("parses Nominatim reverse geocoding JSON response accurately", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        place_id: 99123,
        display_name: "Jalan Medan Merdeka Barat, Gambir, Jakarta Pusat, Indonesia",
        lat: "-6.1754",
        lon: "106.8272",
        type: "secondary",
        address: {
          road: "Jalan Medan Merdeka Barat",
          country_code: "id",
        },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const provider = new NominatimGeocodingProvider("https://nominatim.openstreetmap.org");
    const result = await provider.reverseGeocode(-6.1754, 106.8272);

    expect(result).not.toBeNull();
    expect(result?.name).toBe("Jalan Medan Merdeka Barat");
    expect(result?.countryCode).toBe("ID");
    expect(result?.lat).toBeCloseTo(-6.1754, 4);
  });
});

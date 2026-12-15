import { getRustEngineConfig } from "@/lib/env";
import type { RouteContinuitySummary } from "@/lib/geospatial/types";

export interface RustProcessedRouteSummary {
  originalVertexCount: number;
  validVertexCount: number;
  simplifiedVertexCount: number;
  totalDistanceMeters: number;
  boundingBox: {
    south: number;
    west: number;
    north: number;
    east: number;
  };
  simplifiedCoordinates: [number, number][];
  continuity?: RouteContinuitySummary;
  sharpTurnCount?: number;
}

export interface RustProcessResponse {
  summary: RustProcessedRouteSummary;
  processingTimeMs: number;
  engine: "rust";
}

export interface RustDetectedTurn {
  vertexIndex: number;
  distanceAlongMeters: number;
  lat: number;
  lng: number;
  angleDegrees: number;
  severity: "slight" | "moderate" | "sharp" | "hairpin";
}

export interface RustAnalyzeResponse {
  totalDistanceMeters: number;
  vertexCount: number;
  continuity: RouteContinuitySummary;
  turns: RustDetectedTurn[];
  processingTimeMs: number;
  engine: "rust";
}

export interface RustKinematicSample {
  timeSeconds: number;
  position: { lat: number; lng: number };
  headingDegrees: number;
  speedMps: number;
  accelerationMps2: number;
  distanceMeters: number;
  remainingDistanceMeters: number;
  progress: number;
  curvatureRadPerM: number;
  phase: "accelerating" | "cruising" | "cornering" | "braking" | "stopped";
}

export interface RustKinematicProfile {
  totalDistanceMeters: number;
  totalSimulatedSeconds: number;
  averageSpeedMps: number;
  maxSpeedMps: number;
  samples: RustKinematicSample[];
}

export interface RustKinematicResponse {
  profile: RustKinematicProfile;
  processingTimeMs: number;
  engine: "rust";
}

export interface RustHealthStatus {
  configured: boolean;
  reachable: boolean;
  latencyMs?: number;
  version?: string;
  authEnforced?: boolean;
}

function buildHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Calls the internal Rust geospatial engine to validate, measure, check continuity,
 * and optionally RDP-simplify large route geometries. Returns null when unconfigured
 * or unreachable so callers fall back to TypeScript without downtime.
 */
export async function processRouteWithRust(
  coordinates: [number, number][],
  simplifyEpsilonDegrees?: number
): Promise<RustProcessResponse | null> {
  const config = getRustEngineConfig();
  if (!config || coordinates.length < 2) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);

  try {
    const res = await fetch(`${config.url}/v1/routes/process`, {
      method: "POST",
      headers: buildHeaders(config.token),
      body: JSON.stringify({
        coordinates,
        simplifyEpsilonDegrees,
      }),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) return null;
    const data = (await res.json()) as RustProcessResponse;
    if (!data?.summary || !Array.isArray(data.summary.simplifiedCoordinates)) {
      return null;
    }
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Calls the Rust engine to analyze route continuity and detect significant turns.
 */
export async function analyzeRouteWithRust(
  coordinates: [number, number][],
  minTurnAngleDegrees = 25,
  maxGapMeters = 2500
): Promise<RustAnalyzeResponse | null> {
  const config = getRustEngineConfig();
  if (!config || coordinates.length < 2) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);

  try {
    const res = await fetch(`${config.url}/v1/routes/analyze`, {
      method: "POST",
      headers: buildHeaders(config.token),
      body: JSON.stringify({ coordinates, minTurnAngleDegrees, maxGapMeters }),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) return null;
    const data = (await res.json()) as RustAnalyzeResponse;
    if (!data?.continuity || !Array.isArray(data.turns)) return null;
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Calls the Rust engine to compute a curvature-aware kinematic speed profile along a route.
 */
export async function simulateKinematicsWithRust(params: {
  coordinates: [number, number][];
  maxSpeedMps?: number;
  maxAccelMps2?: number;
  maxDecelMps2?: number;
  maxLateralAccelMps2?: number;
  profileSamples?: number;
}): Promise<RustKinematicResponse | null> {
  const config = getRustEngineConfig();
  if (!config || params.coordinates.length < 2) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const res = await fetch(`${config.url}/v1/simulation/kinematics`, {
      method: "POST",
      headers: buildHeaders(config.token),
      body: JSON.stringify(params),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!res.ok) return null;
    const data = (await res.json()) as RustKinematicResponse;
    if (!data?.profile || !Array.isArray(data.profile.samples) || data.profile.samples.length === 0) {
      return null;
    }
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkRustEngineHealth(): Promise<RustHealthStatus> {
  const config = getRustEngineConfig();
  if (!config) {
    return { configured: false, reachable: false };
  }

  const started = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);

  try {
    const res = await fetch(`${config.url}/health`, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) {
      return { configured: true, reachable: false };
    }
    const body = (await res.json()) as { version?: string; authEnforced?: boolean };
    return {
      configured: true,
      reachable: true,
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
      version: body.version,
      authEnforced: body.authEnforced,
    };
  } catch {
    return { configured: true, reachable: false };
  } finally {
    clearTimeout(timeout);
  }
}

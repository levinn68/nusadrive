import { getRustEngineConfig } from "@/lib/env";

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
}

export interface RustProcessResponse {
  summary: RustProcessedRouteSummary;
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

/**
 * Calls the internal Rust geospatial engine to validate, measure, and optionally
 * RDP-simplify large route geometries. Returns null when unconfigured or unreachable
 * so callers can fall back to TypeScript without downtime.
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
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json",
    };
    if (config.token) {
      headers.Authorization = `Bearer ${config.token}`;
    }

    const res = await fetch(`${config.url}/v1/routes/process`, {
      method: "POST",
      headers,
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

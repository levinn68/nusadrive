import {
  computeBearingDegrees,
  haversineDistanceMeters,
  RouteSampler,
} from "@/lib/simulation/route-sampler";
import type { DrivingPhase, RoutePoint } from "@/lib/simulation/types";
import type { TransportMode } from "@/lib/supabase/types";

export interface KinematicParams {
  maxSpeedMps: number;
  maxAccelMps2: number;
  maxDecelMps2: number;
  maxLateralAccelMps2: number;
  minCornerSpeedMps: number;
}

export interface KinematicNode {
  timeSeconds: number;
  distanceMeters: number;
  progress: number;
  speedMps: number;
  accelerationMps2: number;
  curvatureRadPerM: number;
  phase: DrivingPhase;
}

export function getKinematicParamsForMode(
  mode: TransportMode,
  routeAvgSpeedMps?: number
): KinematicParams {
  switch (mode) {
    case "walking":
      return {
        maxSpeedMps: 1.5,
        maxAccelMps2: 0.9,
        maxDecelMps2: 1.4,
        maxLateralAccelMps2: 1.2,
        minCornerSpeedMps: 0.8,
      };
    case "cycling":
      return {
        maxSpeedMps: 6.5,
        maxAccelMps2: 1.2,
        maxDecelMps2: 2.8,
        maxLateralAccelMps2: 2.0,
        minCornerSpeedMps: 2.2,
      };
    case "bus":
      return {
        maxSpeedMps: Math.min(20, Math.max(12, (routeAvgSpeedMps ?? 13) * 1.25)),
        maxAccelMps2: 1.1,
        maxDecelMps2: 2.4,
        maxLateralAccelMps2: 1.8,
        minCornerSpeedMps: 3.5,
      };
    case "motorcycle":
      return {
        maxSpeedMps: Math.min(28, Math.max(16, (routeAvgSpeedMps ?? 15) * 1.35)),
        maxAccelMps2: 3.0,
        maxDecelMps2: 4.2,
        maxLateralAccelMps2: 3.2,
        minCornerSpeedMps: 4.5,
      };
    case "car":
    default:
      return {
        maxSpeedMps: Math.min(26, Math.max(15, (routeAvgSpeedMps ?? 14) * 1.3)),
        maxAccelMps2: 2.2,
        maxDecelMps2: 3.5,
        maxLateralAccelMps2: 2.6,
        minCornerSpeedMps: 4.0,
      };
  }
}

function signedTurnAngleDegrees(b1: number, b2: number): number {
  let delta = (b2 - b1) % 360;
  if (delta > 180) delta -= 360;
  if (delta <= -180) delta += 360;
  return delta;
}

/**
 * Estimates per-vertex road curvature (rad/m), clamping transition arc length to <= 35 m
 * so sparse OSRM polylines produce realistic intersection cornering speeds.
 */
export function estimateVertexCurvatures(points: RoutePoint[]): number[] {
  const n = points.length;
  if (n < 3) return new Array(n).fill(0);

  const curvatures = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i += 1) {
    const d1 = haversineDistanceMeters(points[i - 1], points[i]);
    const d2 = haversineDistanceMeters(points[i], points[i + 1]);
    if (d1 < 0.5 || d2 < 0.5) continue;

    const b1 = computeBearingDegrees(points[i - 1], points[i]);
    const b2 = computeBearingDegrees(points[i], points[i + 1]);
    const turnRad = (Math.abs(signedTurnAngleDegrees(b1, b2)) * Math.PI) / 180;
    const effectiveArc = Math.min(0.5 * (d1 + d2), 35.0);
    if (effectiveArc > 1e-6) {
      curvatures[i] = turnRad / effectiveArc;
    }
  }
  return curvatures;
}

/**
 * Two-pass curvature-constrained kinematic vehicle speed profile.
 * Clearly models acceleration, cruising, cornering slowdown, and braking to rest.
 */
export class KinematicProfile {
  public readonly nodes: KinematicNode[];
  public readonly totalDistanceMeters: number;
  public readonly totalDurationSeconds: number;
  public readonly maxSpeedMps: number;

  constructor(
    points: RoutePoint[],
    sampler: RouteSampler,
    params: KinematicParams
  ) {
    this.totalDistanceMeters = sampler.totalDistanceMeters;
    if (points.length < 2 || sampler.totalDistanceMeters <= 0) {
      this.nodes = [
        {
          timeSeconds: 0,
          distanceMeters: 0,
          progress: 0,
          speedMps: 0,
          accelerationMps2: 0,
          curvatureRadPerM: 0,
          phase: "stopped",
        },
      ];
      this.totalDurationSeconds = 0;
      this.maxSpeedMps = 0;
      return;
    }

    // Build uniform distance grid capped at 1200 nodes for instant client computation (<2ms)
    const targetStep = Math.max(15, sampler.totalDistanceMeters / 1000);
    const stepCount = Math.max(2, Math.min(1200, Math.ceil(sampler.totalDistanceMeters / targetStep)));
    const vertexCurvatures = estimateVertexCurvatures(points);

    // Precompute cumulative distances of original points for curvature lookup
    const origCumDist: number[] = [0];
    for (let i = 1; i < points.length; i += 1) {
      origCumDist.push(origCumDist[i - 1] + haversineDistanceMeters(points[i - 1], points[i]));
    }

    const distances: number[] = [];
    const curvatures: number[] = [];
    let origIdx = 0;

    for (let i = 0; i <= stepCount; i += 1) {
      const d = (i / stepCount) * sampler.totalDistanceMeters;
      distances.push(d);
      while (origIdx + 1 < origCumDist.length && origCumDist[origIdx + 1] < d) {
        origIdx += 1;
      }
      // Take max curvature in immediate neighborhood so sharp corners aren't skipped by step grid
      const localCurv = Math.max(
        vertexCurvatures[origIdx] ?? 0,
        vertexCurvatures[Math.min(vertexCurvatures.length - 1, origIdx + 1)] ?? 0
      );
      curvatures.push(localCurv);
    }

    const n = distances.length;
    const speedCaps = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      const k = curvatures[i];
      if (k > 1e-4) {
        const cornerSpeed = Math.sqrt(params.maxLateralAccelMps2 / k);
        speedCaps[i] = Math.max(params.minCornerSpeedMps, Math.min(params.maxSpeedMps, cornerSpeed));
      } else {
        speedCaps[i] = params.maxSpeedMps;
      }
    }

    // Pass 1: Forward acceleration envelope from rest
    const forward = new Float64Array(n);
    forward[0] = 0;
    for (let i = 1; i < n; i += 1) {
      const ds = Math.max(0, distances[i] - distances[i - 1]);
      const vReach = Math.sqrt(forward[i - 1] * forward[i - 1] + 2 * params.maxAccelMps2 * ds);
      forward[i] = Math.min(speedCaps[i], vReach);
    }

    // Pass 2: Backward braking envelope to rest at destination
    const speed = new Float64Array(n);
    speed[n - 1] = 0;
    for (let i = n - 2; i >= 0; i -= 1) {
      const ds = Math.max(0, distances[i + 1] - distances[i]);
      const vBrake = Math.sqrt(speed[i + 1] * speed[i + 1] + 2 * params.maxDecelMps2 * ds);
      speed[i] = Math.min(forward[i], vBrake);
    }

    // Integrate time and classify driving phase
    const nodes: KinematicNode[] = [];
    let t = 0;
    let peakSpeed = 0;

    for (let i = 0; i < n; i += 1) {
      let accel = 0;
      if (i > 0) {
        const ds = Math.max(0, distances[i] - distances[i - 1]);
        const vAvg = Math.max(0.5 * (speed[i - 1] + speed[i]), 0.5);
        const dt = ds / vAvg;
        t += dt;
        accel = dt > 1e-6 ? (speed[i] - speed[i - 1]) / dt : 0;
      }

      const v = speed[i];
      if (v > peakSpeed) peakSpeed = v;

      let phase: DrivingPhase;
      if (v < 0.35) {
        phase = "stopped";
      } else if (accel < -0.35) {
        phase = "braking";
      } else if (curvatures[i] > 0.008 && v < params.maxSpeedMps * 0.92) {
        phase = "cornering";
      } else if (accel > 0.25) {
        phase = "accelerating";
      } else {
        phase = "cruising";
      }

      nodes.push({
        timeSeconds: t,
        distanceMeters: distances[i],
        progress: sampler.totalDistanceMeters > 0 ? distances[i] / sampler.totalDistanceMeters : 0,
        speedMps: v,
        accelerationMps2: accel,
        curvatureRadPerM: curvatures[i],
        phase,
      });
    }

    this.nodes = nodes;
    this.totalDurationSeconds = t;
    this.maxSpeedMps = peakSpeed;
  }

  sampleAtTime(rawTimeSeconds: number): KinematicNode {
    const n = this.nodes.length;
    if (n === 0) {
      return {
        timeSeconds: 0,
        distanceMeters: 0,
        progress: 0,
        speedMps: 0,
        accelerationMps2: 0,
        curvatureRadPerM: 0,
        phase: "stopped",
      };
    }
    if (n === 1 || !Number.isFinite(rawTimeSeconds) || rawTimeSeconds <= 0) {
      return this.nodes[0];
    }
    if (rawTimeSeconds >= this.totalDurationSeconds) {
      return this.nodes[n - 1];
    }

    let low = 0;
    let high = n - 2;
    let idx = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (rawTimeSeconds < this.nodes[mid].timeSeconds) {
        high = mid - 1;
      } else if (rawTimeSeconds > this.nodes[mid + 1].timeSeconds) {
        low = mid + 1;
      } else {
        idx = mid;
        break;
      }
    }

    const a = this.nodes[idx];
    const b = this.nodes[idx + 1];
    const dt = b.timeSeconds - a.timeSeconds;
    const f = dt > 1e-6 ? Math.min(1, Math.max(0, (rawTimeSeconds - a.timeSeconds) / dt)) : 0;

    return {
      timeSeconds: rawTimeSeconds,
      distanceMeters: a.distanceMeters + (b.distanceMeters - a.distanceMeters) * f,
      progress: a.progress + (b.progress - a.progress) * f,
      speedMps: a.speedMps + (b.speedMps - a.speedMps) * f,
      accelerationMps2: a.accelerationMps2 + (b.accelerationMps2 - a.accelerationMps2) * f,
      curvatureRadPerM: a.curvatureRadPerM + (b.curvatureRadPerM - a.curvatureRadPerM) * f,
      phase: f < 0.5 ? a.phase : b.phase,
    };
  }

  timeForProgress(rawProgress: number): number {
    const n = this.nodes.length;
    if (n <= 1) return 0;
    const clamped = Number.isFinite(rawProgress) ? Math.min(1, Math.max(0, rawProgress)) : 0;
    const targetDist = clamped * this.totalDistanceMeters;

    let low = 0;
    let high = n - 2;
    let idx = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (targetDist < this.nodes[mid].distanceMeters) {
        high = mid - 1;
      } else if (targetDist > this.nodes[mid + 1].distanceMeters) {
        low = mid + 1;
      } else {
        idx = mid;
        break;
      }
    }

    const a = this.nodes[idx];
    const b = this.nodes[idx + 1];
    const dd = b.distanceMeters - a.distanceMeters;
    const f = dd > 1e-6 ? Math.min(1, Math.max(0, (targetDist - a.distanceMeters) / dd)) : 0;
    return a.timeSeconds + (b.timeSeconds - a.timeSeconds) * f;
  }
}

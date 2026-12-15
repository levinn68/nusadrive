import type { NormalizedRoute, RouteManeuver } from "@/lib/geospatial/types";
import {
  getKinematicParamsForMode,
  KinematicProfile,
} from "@/lib/simulation/kinematic-profile";
import { geoJsonToRoutePoints, RouteSampler } from "@/lib/simulation/route-sampler";
import type {
  DrivingPhase,
  PlaybackSnapshot,
  PlaybackStatus,
} from "@/lib/simulation/types";
import type {
  CameraPreset,
  ImageryMode,
  PlaybackRate,
  SimulationMode,
} from "@/lib/supabase/types";

const ALLOWED_RATES: readonly PlaybackRate[] = [0.5, 1, 2, 4];

/**
 * Deterministic, drift-free virtual driving & route playback controller.
 * Supports two explicitly separated modes:
 * - "kinematic": curvature-constrained acceleration, cornering slowdown, and braking to rest.
 * - "linear": constant-speed geographic route playback proportional to route duration.
 */
export class PlaybackController {
  private sampler: RouteSampler | null = null;
  private kinematicProfile: KinematicProfile | null = null;
  private route: NormalizedRoute | null = null;
  private status: PlaybackStatus = "idle";
  private simulationMode: SimulationMode = "kinematic";
  private elapsedSeconds = 0;
  private linearDurationSeconds = 0;
  private playbackRate: PlaybackRate = 1;
  private cameraPreset: CameraPreset = "follow";
  private imageryMode: ImageryMode = "fallback";
  private errorMessage: string | null = null;

  loadRoute(
    route: NormalizedRoute,
    options?: { imageryMode?: ImageryMode; simulationMode?: SimulationMode }
  ): PlaybackSnapshot {
    const points = geoJsonToRoutePoints(route.geometry.coordinates);
    if (points.length === 0) {
      this.route = null;
      this.sampler = null;
      this.kinematicProfile = null;
      this.status = "error";
      this.errorMessage = "Route geometry contains no valid coordinates.";
      return this.getSnapshot();
    }

    this.route = route;
    this.sampler = new RouteSampler(points);

    const fallbackDuration = Math.max(15, this.sampler.totalDistanceMeters / 13.8);
    this.linearDurationSeconds =
      Number.isFinite(route.durationSeconds) && route.durationSeconds > 0
        ? route.durationSeconds
        : fallbackDuration;

    const avgSpeedMps =
      this.linearDurationSeconds > 0
        ? this.sampler.totalDistanceMeters / this.linearDurationSeconds
        : 14;

    const kinematicParams = getKinematicParamsForMode(route.travelMode, avgSpeedMps);
    this.kinematicProfile = new KinematicProfile(points, this.sampler, kinematicParams);

    this.elapsedSeconds = 0;
    this.status = "paused";
    this.errorMessage = null;
    if (options?.imageryMode) {
      this.imageryMode = options.imageryMode;
    }
    if (options?.simulationMode) {
      this.simulationMode = options.simulationMode;
    }

    return this.getSnapshot();
  }

  private getActiveDurationSeconds(): number {
    if (
      this.simulationMode === "kinematic" &&
      this.kinematicProfile &&
      this.kinematicProfile.totalDurationSeconds > 0
    ) {
      return this.kinematicProfile.totalDurationSeconds;
    }
    return this.linearDurationSeconds;
  }

  setLoading(): PlaybackSnapshot {
    this.status = "loading";
    this.errorMessage = null;
    return this.getSnapshot();
  }

  setError(message: string): PlaybackSnapshot {
    this.status = "error";
    this.errorMessage = message;
    return this.getSnapshot();
  }

  play(): PlaybackSnapshot {
    if (!this.sampler || this.sampler.isEmpty) return this.getSnapshot();
    if (this.status === "finished") {
      this.elapsedSeconds = 0;
    }
    this.status = "playing";
    this.errorMessage = null;
    return this.getSnapshot();
  }

  pause(): PlaybackSnapshot {
    if (this.status === "playing") {
      this.status = "paused";
    }
    return this.getSnapshot();
  }

  restart(): PlaybackSnapshot {
    if (!this.sampler || this.sampler.isEmpty) return this.getSnapshot();
    this.elapsedSeconds = 0;
    this.status = "paused";
    this.errorMessage = null;
    return this.getSnapshot();
  }

  seekProgress(progress: number): PlaybackSnapshot {
    if (!this.sampler || this.sampler.isEmpty) return this.getSnapshot();
    const clamped = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;

    if (this.simulationMode === "kinematic" && this.kinematicProfile) {
      this.elapsedSeconds = this.kinematicProfile.timeForProgress(clamped);
    } else {
      this.elapsedSeconds = clamped * this.linearDurationSeconds;
    }

    if (clamped >= 1) {
      this.status = "finished";
    } else if (this.status === "finished") {
      this.status = "paused";
    }
    return this.getSnapshot();
  }

  setSimulationMode(mode: SimulationMode): PlaybackSnapshot {
    if (mode === this.simulationMode) return this.getSnapshot();
    const currentProgress = this.getSnapshot().progress;
    this.simulationMode = mode;
    if (this.sampler && !this.sampler.isEmpty) {
      if (mode === "kinematic" && this.kinematicProfile) {
        this.elapsedSeconds = this.kinematicProfile.timeForProgress(currentProgress);
      } else {
        this.elapsedSeconds = currentProgress * this.linearDurationSeconds;
      }
    }
    return this.getSnapshot();
  }

  setPlaybackRate(rate: PlaybackRate): PlaybackSnapshot {
    if (ALLOWED_RATES.includes(rate)) {
      this.playbackRate = rate;
    }
    return this.getSnapshot();
  }

  setCameraPreset(preset: CameraPreset): PlaybackSnapshot {
    this.cameraPreset = preset;
    return this.getSnapshot();
  }

  setImageryMode(mode: ImageryMode): PlaybackSnapshot {
    this.imageryMode = mode;
    return this.getSnapshot();
  }

  /**
   * Advances simulation by deltaSeconds (clamped to prevent background-tab jumps).
   */
  tick(deltaSeconds: number): PlaybackSnapshot {
    const totalDuration = this.getActiveDurationSeconds();
    if (this.status !== "playing" || !this.sampler || totalDuration <= 0) {
      return this.getSnapshot();
    }

    const safeDelta = Number.isFinite(deltaSeconds)
      ? Math.min(0.5, Math.max(0, deltaSeconds))
      : 0;

    // Compression keeps long real-world drives watchable while preserving proportional kinematics
    const compressionFactor = totalDuration > 180 ? 6 : totalDuration > 60 ? 3 : 1.5;
    this.elapsedSeconds += safeDelta * this.playbackRate * compressionFactor;

    if (this.elapsedSeconds >= totalDuration) {
      this.elapsedSeconds = totalDuration;
      this.status = "finished";
    }

    return this.getSnapshot();
  }

  getActiveManeuver(): RouteManeuver | null {
    if (!this.route || this.route.maneuvers.length === 0) return null;
    const snap = this.getSnapshot();
    const currentDist = snap.distanceMeters;
    let active = this.route.maneuvers[0];
    for (const maneuver of this.route.maneuvers) {
      if (maneuver.cumulativeDistanceMeters <= currentDist + 25) {
        active = maneuver;
      } else {
        break;
      }
    }
    return active;
  }

  getSnapshot(): PlaybackSnapshot {
    const totalDurationSeconds = this.getActiveDurationSeconds();
    const totalDistanceMeters = this.sampler?.totalDistanceMeters ?? 0;

    let progress = 0;
    let distanceMeters = 0;
    let speedMps = 0;
    let accelerationMps2 = 0;
    let curvatureRadPerM = 0;
    let drivingPhase: DrivingPhase = "stopped";

    if (this.sampler && !this.sampler.isEmpty) {
      if (this.simulationMode === "kinematic" && this.kinematicProfile) {
        const node = this.kinematicProfile.sampleAtTime(this.elapsedSeconds);
        progress = node.progress;
        distanceMeters = node.distanceMeters;
        speedMps = this.status === "playing" ? node.speedMps : 0;
        accelerationMps2 = this.status === "playing" ? node.accelerationMps2 : 0;
        curvatureRadPerM = node.curvatureRadPerM;
        drivingPhase = this.status === "playing" ? node.phase : "stopped";
      } else {
        progress =
          totalDurationSeconds > 0
            ? Math.min(1, Math.max(0, this.elapsedSeconds / totalDurationSeconds))
            : 0;
        distanceMeters = progress * totalDistanceMeters;
        const avgSpeed =
          totalDurationSeconds > 0 ? totalDistanceMeters / totalDurationSeconds : 0;
        speedMps = this.status === "playing" ? avgSpeed : 0;
        accelerationMps2 = 0;
        curvatureRadPerM = 0;
        drivingPhase = this.status === "playing" ? "cruising" : "stopped";
      }
    }

    const sample = this.sampler ? this.sampler.sampleAtDistance(distanceMeters) : null;
    const remainingDistanceMeters = Math.max(0, totalDistanceMeters - distanceMeters);

    return {
      status: this.status,
      simulationMode: this.simulationMode,
      progress,
      distanceMeters,
      remainingDistanceMeters,
      totalDistanceMeters,
      elapsedSeconds: this.elapsedSeconds,
      totalDurationSeconds,
      remainingSeconds: Math.max(0, totalDurationSeconds - this.elapsedSeconds),
      speedMps,
      accelerationMps2,
      curvatureRadPerM,
      drivingPhase,
      playbackRate: this.playbackRate,
      cameraPreset: this.cameraPreset,
      imageryMode: this.imageryMode,
      sample,
      errorMessage: this.errorMessage,
    };
  }
}

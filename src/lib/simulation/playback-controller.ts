import type { NormalizedRoute, RouteManeuver } from "@/lib/geospatial/types";
import { geoJsonToRoutePoints, RouteSampler } from "@/lib/simulation/route-sampler";
import type { PlaybackSnapshot, PlaybackStatus } from "@/lib/simulation/types";
import type { CameraPreset, ImageryMode, PlaybackRate } from "@/lib/supabase/types";

const ALLOWED_RATES: readonly PlaybackRate[] = [0.5, 1, 2, 4];

/**
 * Deterministic, drift-free route playback controller.
 * Computes journey progression from real elapsed deltas scaled by playbackRate
 * and normalized route duration, never relying on hardcoded frame increments.
 */
export class PlaybackController {
  private sampler: RouteSampler | null = null;
  private route: NormalizedRoute | null = null;
  private status: PlaybackStatus = "idle";
  private elapsedSeconds = 0;
  private totalDurationSeconds = 0;
  private playbackRate: PlaybackRate = 1;
  private cameraPreset: CameraPreset = "follow";
  private imageryMode: ImageryMode = "fallback";
  private errorMessage: string | null = null;

  loadRoute(route: NormalizedRoute, options?: { imageryMode?: ImageryMode }): PlaybackSnapshot {
    const points = geoJsonToRoutePoints(route.geometry.coordinates);
    if (points.length === 0) {
      this.route = null;
      this.sampler = null;
      this.status = "error";
      this.errorMessage = "Route geometry contains no valid coordinates.";
      return this.getSnapshot();
    }

    this.route = route;
    this.sampler = new RouteSampler(points);
    // Use real route duration if positive; otherwise estimate at 13.8 m/s (~50 km/h) with a 15s floor
    const fallbackDuration = Math.max(15, this.sampler.totalDistanceMeters / 13.8);
    this.totalDurationSeconds =
      Number.isFinite(route.durationSeconds) && route.durationSeconds > 0
        ? route.durationSeconds
        : fallbackDuration;
    this.elapsedSeconds = 0;
    this.status = "paused";
    this.errorMessage = null;
    if (options?.imageryMode) {
      this.imageryMode = options.imageryMode;
    }

    return this.getSnapshot();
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
    this.elapsedSeconds = clamped * this.totalDurationSeconds;
    if (clamped >= 1) {
      this.status = "finished";
    } else if (this.status === "finished") {
      this.status = "paused";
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
   * Advances playback by deltaSeconds (clamped to prevent huge tab-switch jumps).
   */
  tick(deltaSeconds: number): PlaybackSnapshot {
    if (this.status !== "playing" || !this.sampler || this.totalDurationSeconds <= 0) {
      return this.getSnapshot();
    }

    const safeDelta = Number.isFinite(deltaSeconds)
      ? Math.min(0.5, Math.max(0, deltaSeconds))
      : 0;

    // Scale virtual speed so multi-minute real routes are enjoyable to watch while still proportional
    // At 1x, a 15-minute route plays smoothly in ~90s (10x real-time compression) and scales cleanly with 0.5x/1x/2x/4x.
    const compressionFactor = this.totalDurationSeconds > 120 ? 10 : 2;
    this.elapsedSeconds += safeDelta * this.playbackRate * compressionFactor;

    if (this.elapsedSeconds >= this.totalDurationSeconds) {
      this.elapsedSeconds = this.totalDurationSeconds;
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
    const progress =
      this.totalDurationSeconds > 0
        ? Math.min(1, Math.max(0, this.elapsedSeconds / this.totalDurationSeconds))
        : 0;

    const sample = this.sampler ? this.sampler.sampleAtProgress(progress) : null;
    const totalDistanceMeters = this.sampler?.totalDistanceMeters ?? 0;
    const distanceMeters = sample?.distanceMeters ?? 0;

    return {
      status: this.status,
      progress,
      distanceMeters,
      totalDistanceMeters,
      elapsedSeconds: this.elapsedSeconds,
      totalDurationSeconds: this.totalDurationSeconds,
      remainingSeconds: Math.max(0, this.totalDurationSeconds - this.elapsedSeconds),
      playbackRate: this.playbackRate,
      cameraPreset: this.cameraPreset,
      imageryMode: this.imageryMode,
      sample,
      errorMessage: this.errorMessage,
    };
  }
}

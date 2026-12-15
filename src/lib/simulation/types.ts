import type {
  CameraPreset,
  ImageryMode,
  PlaybackRate,
  SimulationMode,
} from "@/lib/supabase/types";

export interface RoutePoint {
  lat: number;
  lng: number;
  altitudeMeters?: number;
}

export interface RouteSample {
  position: RoutePoint;
  headingDegrees: number;
  distanceMeters: number;
  totalDistanceMeters: number;
  progress: number; // 0..1
  segmentIndex: number;
}

export type PlaybackStatus = "idle" | "loading" | "playing" | "paused" | "finished" | "error";

export type DrivingPhase = "accelerating" | "cruising" | "cornering" | "braking" | "stopped";

export interface PlaybackSnapshot {
  status: PlaybackStatus;
  simulationMode: SimulationMode;
  progress: number; // 0..1
  distanceMeters: number;
  remainingDistanceMeters: number;
  totalDistanceMeters: number;
  elapsedSeconds: number;
  totalDurationSeconds: number;
  remainingSeconds: number;
  speedMps: number;
  accelerationMps2: number;
  curvatureRadPerM: number;
  drivingPhase: DrivingPhase;
  playbackRate: PlaybackRate;
  cameraPreset: CameraPreset;
  imageryMode: ImageryMode;
  sample: RouteSample | null;
  errorMessage: string | null;
}

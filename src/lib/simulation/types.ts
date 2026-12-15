import type { CameraPreset, ImageryMode, PlaybackRate } from "@/lib/supabase/types";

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

export interface PlaybackSnapshot {
  status: PlaybackStatus;
  progress: number; // 0..1
  distanceMeters: number;
  totalDistanceMeters: number;
  elapsedSeconds: number;
  totalDurationSeconds: number;
  remainingSeconds: number;
  playbackRate: PlaybackRate;
  cameraPreset: CameraPreset;
  imageryMode: ImageryMode;
  sample: RouteSample | null;
  errorMessage: string | null;
}

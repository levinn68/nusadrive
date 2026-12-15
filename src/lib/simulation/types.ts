export type PlaybackStatus = "idle" | "loading" | "playing" | "paused" | "finished" | "error";
export type CameraMode = "follow" | "chase" | "aerial";
export type ImageryMode = "photorealistic-3d" | "street-level" | "fallback";
export type Position = { longitude: number; latitude: number; height?: number };
export type RouteStep = { instruction: string; distanceMeters: number; durationSeconds: number; maneuver?: string };
export type Route = { id: string; coordinates: Position[]; distanceMeters: number; durationSeconds: number; steps: RouteStep[] };
export type SimulationState = { status: PlaybackStatus; route: Route | null; progress01: number; elapsedSeconds: number; playbackRate: 0.5 | 1 | 2 | 4; cameraMode: CameraMode; imageryMode: ImageryMode };

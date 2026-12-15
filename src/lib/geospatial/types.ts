import type { GeoPoint, ImageryMode, TransportMode } from "@/lib/supabase/types";

export interface PlaceResult {
  id: string;
  name: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  category?: string;
  countryCode?: string;
  boundingBox?: [number, number, number, number]; // [south, west, north, east]
  provider: string;
  attribution: string;
}

export interface RouteManeuver {
  index: number;
  instruction: string;
  roadName: string;
  maneuverType: string;
  modifier?: string;
  distanceMeters: number;
  durationSeconds: number;
  cumulativeDistanceMeters: number;
  location: GeoPoint;
}

export interface RouteContinuitySummary {
  isContinuous: boolean;
  maxSegmentGapMeters: number;
  discontinuityIndices: number[];
}

export interface RouteIntelligence {
  continuity?: RouteContinuitySummary;
  sharpTurnCount?: number;
  originalVertexCount?: number;
  simplifiedVertexCount?: number;
}

export interface NormalizedRoute {
  id: string;
  name: string;
  travelMode: TransportMode;
  distanceMeters: number;
  durationSeconds: number;
  geometry: {
    type: "LineString";
    coordinates: [number, number][]; // [lng, lat]
  };
  origin: GeoPoint;
  destination: GeoPoint;
  maneuvers: RouteManeuver[];
  provider: string;
  attribution: string;
  warnings: string[];
}

export interface RouteCalculationResult {
  primary: NormalizedRoute;
  alternatives: NormalizedRoute[];
  provider: string;
  attribution: string;
  warnings: string[];
  processingEngine?: "rust" | "typescript-fallback";
  processingTimeMs?: number;
  intelligence?: RouteIntelligence;
}

export interface ImageryLayerStatus {
  mode: ImageryMode;
  available: boolean;
  provider: string;
  attribution: string;
  reason?: string;
  missingEnvVars?: string[];
}

export interface ImageryCoverageResult {
  recommendedMode: ImageryMode;
  photorealistic3d: ImageryLayerStatus;
  streetLevel: ImageryLayerStatus;
  fallback: ImageryLayerStatus;
  checkedAt: string;
  samplePointsChecked: number;
  streetLevelCoverageRatio?: number;
}

export interface GeocodingProvider {
  readonly name: string;
  readonly attribution: string;
  searchPlaces(query: string, limit?: number): Promise<PlaceResult[]>;
  reverseGeocode?(lat: number, lng: number): Promise<PlaceResult | null>;
}

export interface RoutingProvider {
  readonly name: string;
  readonly attribution: string;
  calculateRoute(params: {
    origin: GeoPoint;
    destination: GeoPoint;
    travelMode: TransportMode;
    alternatives?: boolean;
  }): Promise<RouteCalculationResult>;
}

import type { UnitSystem } from "@/lib/supabase/types";

export function formatDistance(meters: number, units: UnitSystem = "metric"): string {
  if (!Number.isFinite(meters) || meters < 0) return "0 m";

  if (units === "imperial") {
    const miles = meters / 1609.344;
    if (miles < 0.2) {
      const feet = Math.round(meters * 3.28084);
      return `${feet} ft`;
    }
    return `${miles.toFixed(miles >= 10 ? 1 : 2)} mi`;
  }

  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  const km = meters / 1000;
  return `${km.toFixed(km >= 10 ? 1 : 2)} km`;
}

export function formatSpeed(speedMps: number, units: UnitSystem = "metric"): string {
  if (!Number.isFinite(speedMps) || speedMps <= 0.05) {
    return units === "imperial" ? "0 mph" : "0 km/h";
  }
  if (units === "imperial") {
    const mph = Math.round(speedMps * 2.236936);
    return `${mph} mph`;
  }
  const kmh = Math.round(speedMps * 3.6);
  return `${kmh} km/h`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0 min";
  const totalSec = Math.round(seconds);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes} min`;
  }
  return `${secs}s`;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "00:00";
  const totalSec = Math.floor(seconds);
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatCompassHeading(degrees: number): string {
  if (!Number.isFinite(degrees)) return "N · 0°";
  const normalized = ((degrees % 360) + 360) % 360;
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const idx = Math.round(normalized / 45) % 8;
  return `${dirs[idx]} · ${Math.round(normalized)}°`;
}

export function formatCoordinates(lat: number, lng: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return "—";
  const latDir = lat >= 0 ? "N" : "S";
  const lngDir = lng >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(4)}° ${latDir}, ${Math.abs(lng).toFixed(4)}° ${lngDir}`;
}

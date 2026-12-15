import {
  getPublicCesiumIonToken,
  getPublicGoogleMapsKey,
  getServerGoogleMapsKey,
} from "@/lib/env";
import type { ImageryCoverageResult, ImageryLayerStatus } from "@/lib/geospatial/types";
import type { GeoPoint, ImageryMode } from "@/lib/supabase/types";

interface StreetViewMetadataResponse {
  status?: string;
}

/**
 * Checks real imagery layer availability without fabricating coverage.
 * Clearly distinguishes photorealistic 3D tiles, street-level panoramas, and open fallback cartography.
 */
export async function checkImageryCoverage(points: GeoPoint[]): Promise<ImageryCoverageResult> {
  const googleBrowserKey = getPublicGoogleMapsKey();
  const googleServerKey = getServerGoogleMapsKey();
  const cesiumIonToken = getPublicCesiumIonToken();

  // Sample up to 3 representative points along the route for street-level metadata checks
  const sampled: GeoPoint[] = [];
  if (points.length === 1) {
    sampled.push(points[0]);
  } else if (points.length === 2) {
    sampled.push(points[0], points[1]);
  } else if (points.length >= 3) {
    sampled.push(points[0], points[Math.floor(points.length / 2)], points[points.length - 1]);
  }

  const photorealistic3d: ImageryLayerStatus = googleBrowserKey
    ? {
        mode: "photorealistic-3d",
        available: true,
        provider: "Google Photorealistic 3D Tiles",
        attribution: "© Google · 3D Tiles coverage varies by region",
      }
    : {
        mode: "photorealistic-3d",
        available: false,
        provider: "Google Photorealistic 3D Tiles",
        attribution: "© Google",
        reason:
          "Photorealistic 3D Tiles require a configured NEXT_PUBLIC_GOOGLE_MAPS_API_KEY with Map Tiles API enabled.",
        missingEnvVars: ["NEXT_PUBLIC_GOOGLE_MAPS_API_KEY"],
      };

  let streetLevel: ImageryLayerStatus;
  let streetLevelCoverageRatio: number | undefined;

  if (googleServerKey && sampled.length > 0) {
    let coveredCount = 0;
    let checkFailed = false;

    for (const point of sampled) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4500);
      try {
        const url = new URL("https://maps.googleapis.com/maps/api/streetview/metadata");
        url.searchParams.set("location", `${point.lat},${point.lng}`);
        url.searchParams.set("key", googleServerKey);
        const res = await fetch(url.toString(), { signal: controller.signal, cache: "no-store" });
        if (res.ok) {
          const data = (await res.json()) as StreetViewMetadataResponse;
          if (data.status === "OK") {
            coveredCount += 1;
          }
        } else {
          checkFailed = true;
        }
      } catch {
        checkFailed = true;
      } finally {
        clearTimeout(timeout);
      }
    }

    streetLevelCoverageRatio = sampled.length > 0 ? coveredCount / sampled.length : 0;
    streetLevel =
      coveredCount > 0
        ? {
            mode: "street-level",
            available: true,
            provider: "Google Street View Metadata",
            attribution: "© Google",
            reason:
              coveredCount < sampled.length
                ? `Street-level panoramas detected on ${coveredCount} of ${sampled.length} sampled route points.`
                : undefined,
          }
        : {
            mode: "street-level",
            available: false,
            provider: "Google Street View Metadata",
            attribution: "© Google",
            reason: checkFailed
              ? "Street-level coverage metadata check could not be completed."
              : "No street-level panoramas were reported at the sampled route coordinates.",
          };
  } else {
    streetLevel = {
      mode: "street-level",
      available: false,
      provider: "Street-Level Panorama Provider",
      attribution: "Provider not configured",
      reason:
        "Street-level panorama verification requires GOOGLE_MAPS_SERVER_KEY (Street View Static API).",
      missingEnvVars: ["GOOGLE_MAPS_SERVER_KEY"],
    };
  }

  const fallback: ImageryLayerStatus = cesiumIonToken
    ? {
        mode: "fallback",
        available: true,
        provider: "OpenStreetMap Imagery + Cesium World Terrain / OSM 3D Buildings",
        attribution: "© OpenStreetMap contributors · Cesium ion",
      }
    : {
        mode: "fallback",
        available: true,
        provider: "OpenStreetMap 2D/3D Cartographic Globe (WGS84 Ellipsoid)",
        attribution: "© OpenStreetMap contributors · CesiumJS",
        reason:
          "Rendering real OpenStreetMap imagery on a WGS84 globe. Add NEXT_PUBLIC_CESIUM_ION_TOKEN for 3D terrain and OSM buildings, or NEXT_PUBLIC_GOOGLE_MAPS_API_KEY for Photorealistic 3D Tiles.",
      };

  let recommendedMode: ImageryMode = "fallback";
  if (photorealistic3d.available) {
    recommendedMode = "photorealistic-3d";
  } else if (streetLevel.available) {
    recommendedMode = "street-level";
  }

  return {
    recommendedMode,
    photorealistic3d,
    streetLevel,
    fallback,
    checkedAt: new Date().toISOString(),
    samplePointsChecked: sampled.length,
    streetLevelCoverageRatio,
  };
}

"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import {
  AlertTriangle,
  Compass,
  Maximize2,
  Minimize2,
  Minus,
  Plus,
  LocateFixed,
} from "lucide-react";
import type { NormalizedRoute } from "@/lib/geospatial/types";
import type { RouteSample } from "@/lib/simulation/types";
import type { CameraPreset, GeoPoint, ImageryMode } from "@/lib/supabase/types";

interface CesiumViewportProps {
  route: NormalizedRoute | null;
  sample: RouteSample | null;
  cameraPreset: CameraPreset;
  imageryMode: ImageryMode;
  isPlaying: boolean;
  seekVersion?: number;
  onActiveLayerChange?: (label: string) => void;
  onMapClick?: (point: GeoPoint) => void;
}

type CesiumModule = typeof import("cesium");

const CAMERA_RIG_PARAMS: Record<
  Exclude<CameraPreset, "free">,
  { pitchDeg: number; rangeMeters: number; heightOffsetMeters: number }
> = {
  cockpit: { pitchDeg: -8, rangeMeters: 24, heightOffsetMeters: 5 },
  chase: { pitchDeg: -15, rangeMeters: 72, heightOffsetMeters: 8 },
  follow: { pitchDeg: -24, rangeMeters: 148, heightOffsetMeters: 8 },
  aerial: { pitchDeg: -62, rangeMeters: 760, heightOffsetMeters: 10 },
};

function shortestAngleDeltaDeg(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg) % 360) + 540) % 360) - 180;
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function CesiumViewport({
  route,
  sample,
  cameraPreset,
  imageryMode,
  isPlaying,
  seekVersion = 0,
  onActiveLayerChange,
  onMapClick,
}: CesiumViewportProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<import("cesium").Viewer | null>(null);
  const cesiumRef = useRef<CesiumModule | null>(null);
  const routeEntityRef = useRef<import("cesium").Entity | null>(null);
  const originEntityRef = useRef<import("cesium").Entity | null>(null);
  const destEntityRef = useRef<import("cesium").Entity | null>(null);
  const vehicleEntityRef = useRef<import("cesium").Entity | null>(null);
  const googleTilesetRef = useRef<import("cesium").Cesium3DTileset | null>(null);

  // Keep latest callback refs so Viewer never re-initializes on parent re-renders
  const onActiveLayerChangeRef = useRef(onActiveLayerChange);
  onActiveLayerChangeRef.current = onActiveLayerChange;
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;

  const smoothedHeadingRef = useRef<number | null>(null);
  const smoothedPitchRef = useRef<number | null>(null);
  const smoothedRangeRef = useRef<number | null>(null);
  const lastAppliedSeekRef = useRef<number>(seekVersion);

  const [ready, setReady] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [activeLayerLabel, setActiveLayerLabel] = useState("OpenStreetMap WGS84 Globe");

  const fitRoute = useCallback(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium || !route) return;

    const coords = route.geometry.coordinates;
    if (coords.length < 2) return;

    const positions = coords.map(([lng, lat]) => Cesium.Cartesian3.fromDegrees(lng, lat, 12));
    const sphere = Cesium.BoundingSphere.fromPoints(positions);
    viewer.camera.flyToBoundingSphere(sphere, {
      duration: 1.1,
      offset: new Cesium.HeadingPitchRange(
        0,
        Cesium.Math.toRadians(-48),
        Math.max(sphere.radius * 2.4, 900)
      ),
    });
  }, [route]);

  // Initialize Cesium Viewer strictly once
  useEffect(() => {
    let cancelled = false;
    let clickHandler: import("cesium").ScreenSpaceEventHandler | null = null;

    async function initViewer() {
      const container = containerRef.current;
      if (!container) return;

      try {
        (window as unknown as { CESIUM_BASE_URL?: string }).CESIUM_BASE_URL = "/cesium";
        const Cesium = await import("cesium");
        if (cancelled) return;
        cesiumRef.current = Cesium;

        const ionToken = process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN?.trim();
        if (ionToken) {
          Cesium.Ion.defaultAccessToken = ionToken;
        }

        const osmProvider = new Cesium.OpenStreetMapImageryProvider({
          url: "https://tile.openstreetmap.org/",
        });

        const viewer = new Cesium.Viewer(container, {
          baseLayer: new Cesium.ImageryLayer(osmProvider),
          baseLayerPicker: false,
          geocoder: false,
          homeButton: false,
          sceneModePicker: false,
          navigationHelpButton: false,
          animation: false,
          timeline: false,
          fullscreenButton: false,
          selectionIndicator: false,
          infoBox: false,
          shouldAnimate: true,
        });

        viewer.scene.globe.enableLighting = false;
        // Mitigate terrain clipping during low-angle cockpit / chase views
        viewer.scene.screenSpaceCameraController.enableCollisionDetection = true;
        viewer.scene.screenSpaceCameraController.minimumZoomDistance = 12;
        if (viewer.scene.skyAtmosphere) viewer.scene.skyAtmosphere.show = true;
        viewer.scene.backgroundColor = Cesium.Color.fromCssColorString("#060a11");

        // Click-to-inspect geographic point (powers live reverse geocoding)
        clickHandler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
        clickHandler.setInputAction((movement: { position: import("cesium").Cartesian2 }) => {
          if (!onMapClickRef.current) return;
          const cartesian = viewer.camera.pickEllipsoid(
            movement.position,
            viewer.scene.globe.ellipsoid
          );
          if (!cartesian) return;
          const cartographic = Cesium.Cartographic.fromCartesian(cartesian);
          const lat = Cesium.Math.toDegrees(cartographic.latitude);
          const lng = Cesium.Math.toDegrees(cartographic.longitude);
          if (Number.isFinite(lat) && Number.isFinite(lng)) {
            onMapClickRef.current({ lat, lng });
          }
        }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

        // Default camera over Indonesia archipelago (Jakarta / Java)
        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(106.8271, -6.1754, 18000),
          orientation: {
            heading: 0,
            pitch: Cesium.Math.toRadians(-52),
            roll: 0,
          },
        });

        // Optional Cesium Ion World Terrain + OSM 3D Buildings
        if (ionToken) {
          try {
            viewer.scene.setTerrain(Cesium.Terrain.fromWorldTerrain());
            const osmBuildings = await Cesium.createOsmBuildingsAsync();
            if (!cancelled && !viewer.isDestroyed()) {
              viewer.scene.primitives.add(osmBuildings);
              const label = "OpenStreetMap + Cesium World Terrain & 3D Buildings";
              setActiveLayerLabel(label);
              onActiveLayerChangeRef.current?.(label);
            }
          } catch {
            // Keep clean OSM WGS84 globe if Ion terrain/buildings fail
          }
        }

        viewerRef.current = viewer;
        setReady(true);
      } catch (error) {
        if (!cancelled) {
          setWebglError(
            error instanceof Error
              ? `WebGL / 3D Globe initialization failed: ${error.message}`
              : "WebGL / 3D Globe is unavailable in this browser environment."
          );
        }
      }
    }

    initViewer();

    return () => {
      cancelled = true;
      if (clickHandler && !clickHandler.isDestroyed()) {
        clickHandler.destroy();
      }
      if (viewerRef.current && !viewerRef.current.isDestroyed()) {
        viewerRef.current.destroy();
      }
      viewerRef.current = null;
    };
  }, []);

  // Toggle optional Google Photorealistic 3D Tiles when configured and selected
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!ready || !viewer || !Cesium) return;

    const googleKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY?.trim();

    async function syncGoogleTiles() {
      if (imageryMode === "photorealistic-3d" && googleKey) {
        if (!googleTilesetRef.current) {
          try {
            const tileset = await Cesium!.Cesium3DTileset.fromUrl(
              `https://tile.googleapis.com/v1/3dtiles/root.json?key=${encodeURIComponent(googleKey)}`
            );
            if (viewer && !viewer.isDestroyed()) {
              viewer.scene.primitives.add(tileset);
              googleTilesetRef.current = tileset;
              setActiveLayerLabel("Google Photorealistic 3D Tiles");
              onActiveLayerChangeRef.current?.("Google Photorealistic 3D Tiles");
            }
          } catch {
            const fallbackLabel = "OpenStreetMap WGS84 Globe (3D Tiles unavailable)";
            setActiveLayerLabel(fallbackLabel);
            onActiveLayerChangeRef.current?.(fallbackLabel);
          }
        } else {
          googleTilesetRef.current.show = true;
          setActiveLayerLabel("Google Photorealistic 3D Tiles");
          onActiveLayerChangeRef.current?.("Google Photorealistic 3D Tiles");
        }
      } else if (googleTilesetRef.current) {
        googleTilesetRef.current.show = false;
        const label = process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN?.trim()
          ? "OpenStreetMap + Cesium World Terrain & 3D Buildings"
          : "OpenStreetMap WGS84 Globe";
        setActiveLayerLabel(label);
        onActiveLayerChangeRef.current?.(label);
      }
    }

    syncGoogleTiles();
  }, [ready, imageryMode]);

  // Render active route polyline + origin/destination pins without reinitializing Viewer
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!ready || !viewer || !Cesium) return;

    smoothedHeadingRef.current = null;
    smoothedPitchRef.current = null;
    smoothedRangeRef.current = null;

    if (routeEntityRef.current) {
      viewer.entities.remove(routeEntityRef.current);
      routeEntityRef.current = null;
    }
    if (originEntityRef.current) {
      viewer.entities.remove(originEntityRef.current);
      originEntityRef.current = null;
    }
    if (destEntityRef.current) {
      viewer.entities.remove(destEntityRef.current);
      destEntityRef.current = null;
    }

    if (!route || route.geometry.coordinates.length < 2) {
      if (vehicleEntityRef.current) {
        viewer.entities.remove(vehicleEntityRef.current);
        vehicleEntityRef.current = null;
      }
      return;
    }

    const flatCoords: number[] = [];
    for (const [lng, lat] of route.geometry.coordinates) {
      flatCoords.push(lng, lat);
    }

    routeEntityRef.current = viewer.entities.add({
      name: route.name,
      polyline: {
        positions: Cesium.Cartesian3.fromDegreesArray(flatCoords),
        width: 6,
        clampToGround: true,
        material: new Cesium.PolylineGlowMaterialProperty({
          glowPower: 0.25,
          color: Cesium.Color.fromCssColorString("#60a5fa"),
        }),
      },
    });

    originEntityRef.current = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(route.origin.lng, route.origin.lat, 8),
      point: {
        pixelSize: 12,
        color: Cesium.Color.fromCssColorString("#34d399"),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
      },
    });

    destEntityRef.current = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(route.destination.lng, route.destination.lat, 8),
      point: {
        pixelSize: 12,
        color: Cesium.Color.fromCssColorString("#f87171"),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
      },
    });

    fitRoute();
  }, [ready, route, fitRoute]);

  // Update moving vehicle marker & 5-mode camera rig smoothly
  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!ready || !viewer || !Cesium || !sample) return;

    const rig =
      cameraPreset === "free" ? CAMERA_RIG_PARAMS.follow : CAMERA_RIG_PARAMS[cameraPreset];
    const targetHeight = Math.max(4.5, rig.heightOffsetMeters);

    const targetPos = Cesium.Cartesian3.fromDegrees(
      sample.position.lng,
      sample.position.lat,
      targetHeight
    );

    if (!vehicleEntityRef.current) {
      vehicleEntityRef.current = viewer.entities.add({
        name: "Virtual Drive Position",
        position: targetPos,
        point: {
          pixelSize: 14,
          color: Cesium.Color.fromCssColorString("#3b82f6"),
          outlineColor: Cesium.Color.WHITE,
          outlineWidth: 3,
        },
      });
    } else {
      vehicleEntityRef.current.position = new Cesium.ConstantPositionProperty(targetPos);
    }

    const didSeek = seekVersion !== lastAppliedSeekRef.current;
    if (didSeek) {
      lastAppliedSeekRef.current = seekVersion;
    }

    // In Free Orbit mode (or while paused without explicit seek), never fight manual camera control
    if (cameraPreset === "free" || (!isPlaying && !didSeek)) {
      return;
    }

    const rawHeading = sample.headingDegrees;
    let effectiveHeading: number;
    if (smoothedHeadingRef.current === null || didSeek) {
      effectiveHeading = normalizeDeg(rawHeading);
    } else {
      const delta = shortestAngleDeltaDeg(smoothedHeadingRef.current, rawHeading);
      effectiveHeading = normalizeDeg(smoothedHeadingRef.current + delta * 0.22);
    }
    smoothedHeadingRef.current = effectiveHeading;

    // Smoothly interpolate pitch and range between camera modes during playback
    let effectivePitch: number;
    let effectiveRange: number;
    if (smoothedPitchRef.current === null || smoothedRangeRef.current === null || !isPlaying) {
      effectivePitch = rig.pitchDeg;
      effectiveRange = rig.rangeMeters;
    } else {
      effectivePitch = smoothedPitchRef.current + (rig.pitchDeg - smoothedPitchRef.current) * 0.16;
      effectiveRange =
        smoothedRangeRef.current + (rig.rangeMeters - smoothedRangeRef.current) * 0.16;
    }
    smoothedPitchRef.current = effectivePitch;
    smoothedRangeRef.current = effectiveRange;

    const headingRad = Cesium.Math.toRadians(effectiveHeading);
    const transform = Cesium.Transforms.eastNorthUpToFixedFrame(targetPos);
    viewer.camera.lookAtTransform(
      transform,
      new Cesium.HeadingPitchRange(headingRad, Cesium.Math.toRadians(effectivePitch), effectiveRange)
    );
    viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
  }, [ready, sample, cameraPreset, isPlaying, seekVersion]);

  useEffect(() => {
    function onFsChange() {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  const handleZoom = (direction: "in" | "out") => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const height = viewer.camera.positionCartographic.height;
    const step = Math.max(80, height * 0.35);
    if (direction === "in") {
      viewer.camera.zoomIn(step);
    } else {
      viewer.camera.zoomOut(step);
    }
  };

  const handleResetNorth = () => {
    const viewer = viewerRef.current;
    const Cesium = cesiumRef.current;
    if (!viewer || !Cesium) return;
    viewer.camera.setView({
      destination: viewer.camera.position,
      orientation: {
        heading: 0,
        pitch: viewer.camera.pitch,
        roll: 0,
      },
    });
  };

  const handleToggleFullscreen = async () => {
    const el = wrapperRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else {
      await el.requestFullscreen().catch(() => {});
    }
  };

  return (
    <div
      ref={wrapperRef}
      style={{ position: "relative", flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}
    >
      {webglError ? (
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: 32,
            textAlign: "center",
            gap: 12,
            background: "var(--bg-elevated)",
          }}
        >
          <AlertTriangle size={32} color="var(--warning)" />
          <h3 style={{ margin: 0, fontSize: 16 }}>3D Map Viewport Unavailable</h3>
          <p style={{ margin: 0, maxWidth: 440, fontSize: 13, color: "var(--text-secondary)" }}>
            {webglError}
          </p>
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)" }}>
            Route calculation, kinematic simulation, and turn-by-turn navigation remain active in
            the sidebar.
          </p>
        </div>
      ) : (
        <div
          ref={containerRef}
          className="nd-cesium-canvas"
          aria-label="Interactive 3D geographic map powered by CesiumJS"
        />
      )}

      {/* Floating Map Controls (Liquid Glass Layer) */}
      <div className="nd-map-controls" aria-label="Map controls">
        <button
          type="button"
          className="nd-btn nd-btn-icon glass-surface"
          onClick={() => handleZoom("in")}
          aria-label="Zoom in"
          title="Zoom in"
        >
          <Plus size={18} />
        </button>
        <button
          type="button"
          className="nd-btn nd-btn-icon glass-surface"
          onClick={() => handleZoom("out")}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <Minus size={18} />
        </button>
        <button
          type="button"
          className="nd-btn nd-btn-icon glass-surface"
          onClick={handleResetNorth}
          aria-label="Align north"
          title="Align north"
        >
          <Compass size={18} />
        </button>
        {route && (
          <button
            type="button"
            className="nd-btn nd-btn-icon glass-surface"
            onClick={fitRoute}
            aria-label="Fit route in view"
            title="Fit route in view"
          >
            <LocateFixed size={18} />
          </button>
        )}
        <button
          type="button"
          className="nd-btn nd-btn-icon glass-surface"
          onClick={handleToggleFullscreen}
          aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
        >
          {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
      </div>

      {/* Real Provider Attribution Bar */}
      <div className="nd-attribution-bar">
        <span>Active 3D Layer: {activeLayerLabel}</span>
        <span>
          Map data © OpenStreetMap contributors · Rendering by CesiumJS
          {route ? ` · ${route.attribution}` : ""}
        </span>
      </div>
    </div>
  );
}

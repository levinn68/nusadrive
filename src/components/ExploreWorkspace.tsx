"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  ArrowUpDown,
  Bike,
  Bookmark,
  BookmarkCheck,
  Bus,
  Camera,
  Car,
  CheckCircle2,
  Cpu,
  Eye,
  Footprints,
  Gauge,
  Info,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  Play,
  RotateCcw,
  Route as RouteIcon,
  Sparkles,
  X,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { CesiumViewport } from "@/components/CesiumViewport";
import { PlaceSearchInput } from "@/components/PlaceSearchInput";
import {
  formatCompassHeading,
  formatCoordinates,
  formatDistance,
  formatDuration,
  formatSpeed,
  formatTimecode,
} from "@/lib/format";
import type {
  ImageryCoverageResult,
  NormalizedRoute,
  PlaceResult,
  RouteCalculationResult,
} from "@/lib/geospatial/types";
import { PlaybackController } from "@/lib/simulation/playback-controller";
import type { DrivingPhase, PlaybackSnapshot } from "@/lib/simulation/types";
import type {
  CameraPreset,
  GeoPoint,
  ImageryMode,
  PlaybackRate,
  SimulationMode,
  TransportMode,
  UnitSystem,
} from "@/lib/supabase/types";

const TRANSPORT_MODES: { value: TransportMode; label: string; icon: typeof Car }[] = [
  { value: "car", label: "Car", icon: Car },
  { value: "motorcycle", label: "Moto", icon: Navigation },
  { value: "bus", label: "Bus", icon: Bus },
  { value: "cycling", label: "Cycle", icon: Bike },
  { value: "walking", label: "Walk", icon: Footprints },
];

const CAMERA_PRESETS: { value: CameraPreset; label: string; keyHint: string }[] = [
  { value: "cockpit", label: "Cockpit", keyHint: "1" },
  { value: "chase", label: "Chase", keyHint: "2" },
  { value: "follow", label: "Follow", keyHint: "3" },
  { value: "aerial", label: "Aerial", keyHint: "4" },
  { value: "free", label: "Free", keyHint: "5" },
];

const PLAYBACK_RATES: PlaybackRate[] = [0.5, 1, 2, 4];

const PHASE_LABELS: Record<DrivingPhase, string> = {
  accelerating: "Accelerating",
  cruising: "Cruising",
  cornering: "Cornering",
  braking: "Braking",
  stopped: "Stopped",
};

// Real geographic coordinates routed live through OSRM (never synthetic geometry)
const STARTER_ROUTES: {
  label: string;
  origin: { name: string; point: GeoPoint };
  destination: { name: string; point: GeoPoint };
}[] = [
  {
    label: "Jakarta: Monas → Bundaran HI",
    origin: { name: "Monas, Jakarta", point: { lat: -6.1754, lng: 106.8272 } },
    destination: { name: "Bundaran HI, Jakarta", point: { lat: -6.195, lng: 106.823 } },
  },
  {
    label: "Bali: Kuta → Uluwatu",
    origin: { name: "Kuta Beach, Bali", point: { lat: -8.7184, lng: 115.1686 } },
    destination: { name: "Uluwatu Temple, Bali", point: { lat: -8.8291, lng: 115.0849 } },
  },
];

export function ExploreWorkspace() {
  const searchParams = useSearchParams();
  const routeIdParam = searchParams.get("routeId");
  const { user } = useAuth();

  const controllerRef = useRef<PlaybackController>(new PlaybackController());
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);

  const [originText, setOriginText] = useState("");
  const [destinationText, setDestinationText] = useState("");
  const [originPlace, setOriginPlace] = useState<{ name: string; point: GeoPoint } | null>(null);
  const [destinationPlace, setDestinationPlace] = useState<{
    name: string;
    point: GeoPoint;
  } | null>(null);
  const [travelMode, setTravelMode] = useState<TransportMode>("car");
  const [units, setUnits] = useState<UnitSystem>("metric");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [seekVersion, setSeekVersion] = useState(0);

  const [calculating, setCalculating] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routeResult, setRouteResult] = useState<RouteCalculationResult | null>(null);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [coverage, setCoverage] = useState<ImageryCoverageResult | null>(null);
  const [coverageLoading, setCoverageLoading] = useState(false);
  const [activeSavedRouteId, setActiveSavedRouteId] = useState<string | null>(null);

  // Reverse-geocoded clicked map location
  const [inspectedPlace, setInspectedPlace] = useState<{
    loading: boolean;
    point: GeoPoint;
    place: PlaceResult | null;
  } | null>(null);

  const [snapshot, setSnapshot] = useState<PlaybackSnapshot>(() =>
    controllerRef.current.getSnapshot()
  );

  // Save route form state
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [savePublic, setSavePublic] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  const allRoutes = useMemo(() => {
    if (!routeResult) return [];
    return [routeResult.primary, ...routeResult.alternatives];
  }, [routeResult]);

  const activeRoute: NormalizedRoute | null = allRoutes[selectedRouteIndex] ?? null;
  const activeManeuver = useMemo(
    () => (activeRoute ? controllerRef.current.getActiveManeuver() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeRoute, snapshot.distanceMeters]
  );

  // Load user preferences if authenticated
  useEffect(() => {
    if (!user) return;
    fetch("/api/preferences")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data?.preferences) return;
        const p = data.preferences;
        if (p.preferred_transport) setTravelMode(p.preferred_transport);
        if (p.units) setUnits(p.units);
        if (p.preferred_camera) {
          setSnapshot(controllerRef.current.setCameraPreset(p.preferred_camera));
        }
        if (p.simulation_mode === "kinematic" || p.simulation_mode === "linear") {
          setSnapshot(controllerRef.current.setSimulationMode(p.simulation_mode));
        }
        if (p.playback_rate && PLAYBACK_RATES.includes(Number(p.playback_rate) as PlaybackRate)) {
          setSnapshot(
            controllerRef.current.setPlaybackRate(Number(p.playback_rate) as PlaybackRate)
          );
        }
      })
      .catch(() => {});
  }, [user]);

  const runCoverageCheck = useCallback(async (route: NormalizedRoute) => {
    setCoverageLoading(true);
    try {
      const coords = route.geometry.coordinates;
      const points: GeoPoint[] = [
        { lng: coords[0][0], lat: coords[0][1] },
        { lng: coords[Math.floor(coords.length / 2)][0], lat: coords[Math.floor(coords.length / 2)][1] },
        { lng: coords[coords.length - 1][0], lat: coords[coords.length - 1][1] },
      ];
      const res = await fetch("/api/imagery/coverage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ points }),
      });
      if (res.ok) {
        const data = (await res.json()) as ImageryCoverageResult;
        setCoverage(data);
        setSnapshot(controllerRef.current.setImageryMode(data.recommendedMode));
      }
    } catch {
      // Keep fallback status
    } finally {
      setCoverageLoading(false);
    }
  }, []);

  // Load saved route when ?routeId=<uuid> is present
  useEffect(() => {
    if (!routeIdParam) return;
    let cancelled = false;

    async function loadSavedRoute() {
      setCalculating(true);
      setRouteError(null);
      try {
        const res = await fetch(`/api/saved-routes/${encodeURIComponent(routeIdParam!)}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !data.route) {
          setRouteError(data.error || "Unable to load saved route.");
          return;
        }
        const saved = data.route;
        const coords: [number, number][] = saved.routeGeojson?.coordinates ?? [];
        if (coords.length < 2) {
          setRouteError("Saved route does not contain valid road geometry.");
          return;
        }
        const originPt = saved.origin ?? { lng: coords[0][0], lat: coords[0][1] };
        const destPt = saved.destination ?? {
          lng: coords[coords.length - 1][0],
          lat: coords[coords.length - 1][1],
        };

        const normalized: NormalizedRoute = {
          id: saved.id,
          name: saved.name,
          travelMode: saved.travelMode,
          distanceMeters: saved.distanceMeters,
          durationSeconds: saved.durationSeconds,
          geometry: saved.routeGeojson,
          origin: originPt,
          destination: destPt,
          maneuvers: [],
          provider: saved.provider,
          attribution: saved.attribution,
          warnings: [],
        };

        setOriginText(saved.originName);
        setDestinationText(saved.destinationName);
        setOriginPlace({ name: saved.originName, point: originPt });
        setDestinationPlace({ name: saved.destinationName, point: destPt });
        setTravelMode(saved.travelMode);
        setActiveSavedRouteId(saved.id);
        setRouteResult({
          primary: normalized,
          alternatives: [],
          provider: saved.provider,
          attribution: saved.attribution,
          warnings: [],
        });
        setSelectedRouteIndex(0);
        setSnapshot(controllerRef.current.loadRoute(normalized));
        runCoverageCheck(normalized);
      } catch {
        if (!cancelled) setRouteError("Network error while loading saved route.");
      } finally {
        if (!cancelled) setCalculating(false);
      }
    }

    loadSavedRoute();
    return () => {
      cancelled = true;
    };
  }, [routeIdParam, runCoverageCheck]);

  // Persist simulation session updates for signed-in users
  const syncSession = useCallback(
    async (nextStatus: "started" | "paused" | "completed") => {
      if (!user) return;
      const snap = controllerRef.current.getSnapshot();
      try {
        if (!activeSessionIdRef.current) {
          const res = await fetch("/api/sessions", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              savedRouteId: activeSavedRouteId,
              cameraMode: snap.cameraPreset,
              simulationMode: snap.simulationMode,
              imageryMode: snap.imageryMode,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            activeSessionIdRef.current = data.session?.id ?? null;
          }
        } else {
          await fetch(`/api/sessions/${activeSessionIdRef.current}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              status: nextStatus,
              progress: Number(snap.progress.toFixed(5)),
              elapsedSeconds: Math.round(snap.elapsedSeconds),
              cameraMode: snap.cameraPreset,
              simulationMode: snap.simulationMode,
              imageryMode: snap.imageryMode,
            }),
          });
        }
      } catch {
        // Non-blocking telemetry persistence
      }
    },
    [user, activeSavedRouteId]
  );

  // Guard animation loop against background tab throttling / delta spikes
  useEffect(() => {
    function handleVisibility() {
      if (document.hidden) {
        lastFrameRef.current = null;
        if (controllerRef.current.getSnapshot().status === "playing") {
          setSnapshot(controllerRef.current.pause());
          syncSession("paused");
        }
      } else {
        lastFrameRef.current = null;
      }
    }
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [syncSession]);

  // Drift-free animation loop
  useEffect(() => {
    if (snapshot.status !== "playing") {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameRef.current = null;
      return;
    }

    const step = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const deltaSeconds = Math.min((now - lastFrameRef.current) / 1000, 0.25);
      lastFrameRef.current = now;

      const next = controllerRef.current.tick(deltaSeconds);
      setSnapshot(next);

      if (next.status === "playing") {
        rafRef.current = requestAnimationFrame(step);
      } else if (next.status === "finished") {
        syncSession("completed");
      }
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [snapshot.status, syncSession]);

  const handlePlayPause = useCallback(() => {
    if (controllerRef.current.getSnapshot().status === "playing") {
      setSnapshot(controllerRef.current.pause());
      syncSession("paused");
    } else {
      setSnapshot(controllerRef.current.play());
      syncSession("started");
    }
  }, [syncSession]);

  const handleRestart = useCallback(() => {
    setSnapshot(controllerRef.current.restart());
    setSeekVersion((v) => v + 1);
  }, []);

  const handleCameraPreset = useCallback((preset: CameraPreset) => {
    setSnapshot(controllerRef.current.setCameraPreset(preset));
    setSeekVersion((v) => v + 1);
  }, []);

  const handleSimulationMode = useCallback((mode: SimulationMode) => {
    setSnapshot(controllerRef.current.setSimulationMode(mode));
  }, []);

  // Click anywhere on the 3D globe to reverse-geocode that location
  const handleMapClick = useCallback(async (point: GeoPoint) => {
    setInspectedPlace({ loading: true, point, place: null });
    try {
      const res = await fetch(
        `/api/places/reverse?lat=${encodeURIComponent(point.lat.toFixed(6))}&lng=${encodeURIComponent(point.lng.toFixed(6))}`
      );
      if (res.ok) {
        const data = (await res.json()) as { place: PlaceResult | null };
        setInspectedPlace({ loading: false, point, place: data.place });
      } else {
        setInspectedPlace({ loading: false, point, place: null });
      }
    } catch {
      setInspectedPlace({ loading: false, point, place: null });
    }
  }, []);

  // Cockpit keyboard shortcuts (Space = play/pause, R = restart, 1-5 = camera presets, M = sim mode)
  useEffect(() => {
    if (!activeRoute) return;

    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        handlePlayPause();
      } else if (e.key === "r" || e.key === "R") {
        e.preventDefault();
        handleRestart();
      } else if (e.key === "m" || e.key === "M") {
        const current = controllerRef.current.getSnapshot().simulationMode;
        handleSimulationMode(current === "kinematic" ? "linear" : "kinematic");
      } else if (e.key === "1") {
        handleCameraPreset("cockpit");
      } else if (e.key === "2") {
        handleCameraPreset("chase");
      } else if (e.key === "3") {
        handleCameraPreset("follow");
      } else if (e.key === "4") {
        handleCameraPreset("aerial");
      } else if (e.key === "5") {
        handleCameraPreset("free");
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeRoute, handlePlayPause, handleRestart, handleCameraPreset, handleSimulationMode]);

  const recordRecentSearch = useCallback(
    async (place: PlaceResult) => {
      if (!user) return;
      try {
        await fetch("/api/recent-searches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            query: place.name,
            placeName: place.name,
            formattedAddress: place.formattedAddress,
            location: { lat: place.lat, lng: place.lng },
          }),
        });
      } catch {
        // Ignore non-blocking search history error
      }
    },
    [user]
  );

  const calculateRouteBetween = useCallback(
    async (
      origin: { name: string; point: GeoPoint },
      destination: { name: string; point: GeoPoint },
      mode: TransportMode
    ) => {
      setCalculating(true);
      setRouteError(null);
      setSaveFeedback(null);
      setActiveSavedRouteId(null);
      activeSessionIdRef.current = null;
      setSnapshot(controllerRef.current.setLoading());

      try {
        const res = await fetch("/api/routes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            origin: origin.point,
            destination: destination.point,
            travelMode: mode,
            alternatives: true,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          const message = data.error || "Unable to calculate route.";
          setRouteError(message);
          setSnapshot(controllerRef.current.setError(message));
          return;
        }

        const calc = data as RouteCalculationResult;
        setRouteResult(calc);
        setSelectedRouteIndex(0);
        setSaveName(`${origin.name} to ${destination.name}`);
        setSnapshot(controllerRef.current.loadRoute(calc.primary));
        runCoverageCheck(calc.primary);
      } catch {
        const message = "Network error while contacting the routing service.";
        setRouteError(message);
        setSnapshot(controllerRef.current.setError(message));
      } finally {
        setCalculating(false);
      }
    },
    [runCoverageCheck]
  );

  const handleCalculateRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!originPlace || !destinationPlace) {
      setRouteError("Select both an origin and a destination from the place search suggestions.");
      return;
    }
    await calculateRouteBetween(originPlace, destinationPlace, travelMode);
  };

  const handleStarterRoute = (starter: (typeof STARTER_ROUTES)[number]) => {
    setOriginText(starter.origin.name);
    setDestinationText(starter.destination.name);
    setOriginPlace(starter.origin);
    setDestinationPlace(starter.destination);
    void calculateRouteBetween(starter.origin, starter.destination, travelMode);
  };

  const handleSelectAlternative = (idx: number) => {
    const chosen = allRoutes[idx];
    if (!chosen) return;
    setSelectedRouteIndex(idx);
    activeSessionIdRef.current = null;
    setSnapshot(controllerRef.current.loadRoute(chosen, { imageryMode: snapshot.imageryMode }));
  };

  const handleSwap = () => {
    setOriginText(destinationText);
    setDestinationText(originText);
    setOriginPlace(destinationPlace);
    setDestinationPlace(originPlace);
  };

  const handleSaveRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoute || !originPlace || !destinationPlace) return;

    setSaving(true);
    setSaveFeedback(null);
    try {
      const res = await fetch("/api/saved-routes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: saveName.trim() || `${originPlace.name} to ${destinationPlace.name}`,
          originName: originPlace.name,
          origin: originPlace.point,
          destinationName: destinationPlace.name,
          destination: destinationPlace.point,
          travelMode: activeRoute.travelMode,
          distanceMeters: activeRoute.distanceMeters,
          durationSeconds: activeRoute.durationSeconds,
          routeGeojson: activeRoute.geometry,
          provider: activeRoute.provider,
          attribution: activeRoute.attribution,
          isPublic: savePublic,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSaveFeedback(data.error || "Could not save route.");
      } else {
        setActiveSavedRouteId(data.route?.id ?? null);
        setSaveFeedback("Route saved to your library.");
        setSaveOpen(false);
      }
    } catch {
      setSaveFeedback("Network error while saving route.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`nd-workspace ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      {/* Left Sidebar: Route Planner, Alternatives, Coverage, Turn-by-Turn */}
      {!sidebarCollapsed && (
        <aside className="nd-sidebar" aria-label="Route planner and journey details">
          <section className="nd-panel">
            <div className="nd-panel-title">
              <div>
                <div className="nd-eyebrow">Geospatial Planner</div>
                <span style={{ fontSize: 17, fontWeight: 700 }}>Plan a Real-World Drive</span>
              </div>
              <button
                type="button"
                className="nd-btn nd-btn-icon"
                onClick={handleSwap}
                aria-label="Swap origin and destination"
                title="Swap origin and destination"
              >
                <ArrowUpDown size={16} />
              </button>
            </div>

            <form
              onSubmit={handleCalculateRoute}
              style={{ display: "flex", flexDirection: "column", gap: 12 }}
            >
              <PlaceSearchInput
                id="origin-input"
                label="Origin"
                placeholder="Search starting city, road, or landmark"
                value={originText}
                dotColor="origin"
                onValueChange={(val) => {
                  setOriginText(val);
                  if (!val) setOriginPlace(null);
                }}
                onSelectPlace={(place) => {
                  setOriginPlace({ name: place.name, point: { lat: place.lat, lng: place.lng } });
                  recordRecentSearch(place);
                }}
              />

              <PlaceSearchInput
                id="destination-input"
                label="Destination"
                placeholder="Search destination address or landmark"
                value={destinationText}
                dotColor="destination"
                onValueChange={(val) => {
                  setDestinationText(val);
                  if (!val) setDestinationPlace(null);
                }}
                onSelectPlace={(place) => {
                  setDestinationPlace({
                    name: place.name,
                    point: { lat: place.lat, lng: place.lng },
                  });
                  recordRecentSearch(place);
                }}
              />

              <div>
                <div className="nd-eyebrow" style={{ marginBottom: 6 }}>
                  Travel Profile
                </div>
                <div className="nd-mode-grid" role="radiogroup" aria-label="Travel mode">
                  {TRANSPORT_MODES.map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={travelMode === value}
                      className={`nd-mode-btn ${travelMode === value ? "active" : ""}`}
                      onClick={() => setTravelMode(value)}
                    >
                      <Icon size={15} aria-hidden="true" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {routeError && (
                <div className="nd-alert nd-alert-error" role="alert">
                  <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{routeError}</span>
                </div>
              )}

              <button
                type="submit"
                className="nd-btn nd-btn-primary"
                disabled={calculating || !originPlace || !destinationPlace}
              >
                {calculating ? (
                  <>
                    <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
                    <span>Calculating Road Route...</span>
                  </>
                ) : (
                  <>
                    <RouteIcon size={16} />
                    <span>Calculate Real Route</span>
                  </>
                )}
              </button>
            </form>

            {/* Quick Live OSRM Starter Corridors */}
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--border-subtle)" }}>
              <div
                className="nd-eyebrow"
                style={{ marginBottom: 8, display: "flex", alignItems: "center", gap: 6 }}
              >
                <Sparkles size={12} color="var(--accent-bright)" aria-hidden="true" />
                <span>Quick Live Corridors</span>
              </div>
              <div className="nd-starter-chips">
                {STARTER_ROUTES.map((starter) => (
                  <button
                    key={starter.label}
                    type="button"
                    className="nd-chip-btn"
                    disabled={calculating}
                    onClick={() => handleStarterRoute(starter)}
                  >
                    {starter.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Calculated Routes & Save */}
          {activeRoute && (
            <section className="nd-panel" aria-label="Calculated routes">
              <div className="nd-panel-title">
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span>Road Routes ({allRoutes.length})</span>
                  {routeResult?.processingEngine && (
                    <span
                      className={`nd-badge ${
                        routeResult.processingEngine === "rust"
                          ? "nd-badge-success"
                          : "nd-badge-accent"
                      }`}
                      title="Geospatial geometry processing engine"
                    >
                      <Cpu size={11} aria-hidden="true" />
                      {routeResult.processingEngine === "rust" ? "Rust Engine" : "TS Engine"}
                      {typeof routeResult.processingTimeMs === "number"
                        ? ` · ${routeResult.processingTimeMs.toFixed(1)}ms`
                        : ""}
                    </span>
                  )}
                </div>
                {user ? (
                  <button
                    type="button"
                    className="nd-btn"
                    style={{ minHeight: 34, padding: "0 11px", fontSize: 12 }}
                    onClick={() => setSaveOpen((prev) => !prev)}
                  >
                    {activeSavedRouteId ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
                    <span>{activeSavedRouteId ? "Saved" : "Save Route"}</span>
                  </button>
                ) : (
                  <Link
                    href="/auth"
                    className="nd-badge nd-badge-accent"
                    title="Sign in to save routes"
                  >
                    Sign in to save
                  </Link>
                )}
              </div>

              {routeResult?.intelligence && (
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    gap: 6,
                    marginBottom: 10,
                    fontSize: 11,
                  }}
                >
                  {routeResult.intelligence.continuity && (
                    <span
                      className={`nd-badge ${
                        routeResult.intelligence.continuity.isContinuous
                          ? "nd-badge-success"
                          : "nd-badge-warning"
                      }`}
                    >
                      {routeResult.intelligence.continuity.isContinuous
                        ? "Continuous Geometry"
                        : `${routeResult.intelligence.continuity.discontinuityIndices.length} Gap(s)`}
                    </span>
                  )}
                  {typeof routeResult.intelligence.sharpTurnCount === "number" && (
                    <span className="nd-badge">
                      {routeResult.intelligence.sharpTurnCount} Sharp Turn
                      {routeResult.intelligence.sharpTurnCount === 1 ? "" : "s"}
                    </span>
                  )}
                </div>
              )}

              {saveFeedback && (
                <div className="nd-alert nd-alert-success" style={{ marginBottom: 10 }}>
                  <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{saveFeedback}</span>
                </div>
              )}

              {saveOpen && user && (
                <form
                  onSubmit={handleSaveRoute}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 10,
                    marginBottom: 12,
                    padding: 12,
                    borderRadius: 12,
                    background: "var(--bg-surface)",
                    border: "1px solid var(--border-subtle)",
                  }}
                >
                  <input
                    type="text"
                    className="nd-input"
                    value={saveName}
                    onChange={(e) => setSaveName(e.target.value)}
                    placeholder="Route title"
                    required
                  />
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={savePublic}
                      onChange={(e) => setSavePublic(e.target.checked)}
                    />
                    <span>Make route publicly discoverable</span>
                  </label>
                  <button type="submit" className="nd-btn nd-btn-primary" disabled={saving}>
                    {saving ? "Saving..." : "Confirm Save"}
                  </button>
                </form>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {allRoutes.map((candidate, idx) => {
                  const selected = idx === selectedRouteIndex;
                  return (
                    <button
                      key={candidate.id}
                      type="button"
                      onClick={() => handleSelectAlternative(idx)}
                      style={{
                        width: "100%",
                        textAlign: "left",
                        padding: 12,
                        borderRadius: 14,
                        border: `1px solid ${
                          selected ? "var(--accent-bright)" : "var(--border-subtle)"
                        }`,
                        background: selected ? "var(--accent-soft)" : "var(--bg-surface)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                        }}
                      >
                        <strong style={{ fontSize: 13 }}>{candidate.name}</strong>
                        <span className="nd-badge">
                          {formatDistance(candidate.distanceMeters, units)}
                        </span>
                      </div>
                      <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                        Est. {formatDuration(candidate.durationSeconds)} ·{" "}
                        {candidate.geometry.coordinates.length} GPS nodes
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeRoute.warnings.length > 0 && (
                <div className="nd-alert nd-alert-warning" style={{ marginTop: 10 }}>
                  <Info size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{activeRoute.warnings.join(" ")}</span>
                </div>
              )}
            </section>
          )}

          {/* Honest Imagery Coverage Panel */}
          <section className="nd-panel" aria-label="Imagery layer coverage">
            <div className="nd-panel-title">
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <Layers size={15} color="var(--accent-bright)" />
                Imagery Coverage
              </span>
              {coverageLoading && <span className="nd-badge">Checking...</span>}
            </div>

            {!coverage ? (
              <p style={{ margin: 0, fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                Calculate a road route to inspect real-world imagery availability (Photorealistic 3D
                Tiles, Street-Level Panoramas, or OpenStreetMap WGS84 fallback).
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>Photorealistic 3D Tiles</span>
                  <span
                    className={`nd-badge ${
                      coverage.photorealistic3d.available ? "nd-badge-success" : "nd-badge-warning"
                    }`}
                  >
                    {coverage.photorealistic3d.available ? "Available" : "Unavailable"}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>Street-Level Panoramas</span>
                  <span
                    className={`nd-badge ${
                      coverage.streetLevel.available ? "nd-badge-success" : "nd-badge-warning"
                    }`}
                  >
                    {coverage.streetLevel.available ? "Detected" : "Unavailable"}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span>OpenStreetMap 3D Globe</span>
                  <span className="nd-badge nd-badge-success">Active Fallback</span>
                </div>

                {coverage.fallback.reason && (
                  <p style={{ margin: "4px 0 0", color: "var(--text-muted)", lineHeight: 1.45 }}>
                    {coverage.fallback.reason}
                  </p>
                )}

                {coverage.photorealistic3d.available && (
                  <div style={{ display: "flex", gap: 6, marginTop: 4 }}>
                    {(["photorealistic-3d", "fallback"] as ImageryMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        className={`nd-btn ${snapshot.imageryMode === mode ? "nd-btn-primary" : ""}`}
                        style={{ flex: 1, minHeight: 34, fontSize: 11 }}
                        onClick={() =>
                          setSnapshot(controllerRef.current.setImageryMode(mode))
                        }
                      >
                        {mode === "photorealistic-3d" ? "3D Tiles" : "OSM Globe"}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Turn-by-Turn Maneuvers */}
          {activeRoute && activeRoute.maneuvers.length > 0 && (
            <section className="nd-panel" aria-label="Turn-by-turn directions">
              <div className="nd-panel-title">
                <span>Turn-by-Turn ({activeRoute.maneuvers.length})</span>
              </div>
              <ol
                style={{
                  margin: 0,
                  padding: 0,
                  listStyle: "none",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                  maxHeight: 260,
                  overflowY: "auto",
                }}
              >
                {activeRoute.maneuvers.map((step) => {
                  const isCurrent = activeManeuver?.index === step.index;
                  return (
                    <li
                      key={step.index}
                      style={{
                        padding: "8px 10px",
                        borderRadius: 10,
                        border: `1px solid ${
                          isCurrent ? "var(--accent-bright)" : "var(--border-subtle)"
                        }`,
                        background: isCurrent ? "var(--accent-soft)" : "var(--bg-surface)",
                        fontSize: 12,
                      }}
                    >
                      <div style={{ fontWeight: 600 }}>{step.instruction}</div>
                      <div style={{ color: "var(--text-muted)", marginTop: 2 }}>
                        {formatDistance(step.distanceMeters, units)} ·{" "}
                        {formatDuration(step.durationSeconds)}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          )}
        </aside>
      )}

      {/* Main 3D Geographic Viewport & Floating Playback Cockpit */}
      <section className="nd-viewport-wrap" aria-label="3D Simulation Cockpit">
        {/* Top Floating Telemetry HUD (Liquid Glass Layer) */}
        <div className="nd-hud-top">
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexWrap: "wrap" }}>
            <button
              type="button"
              className="nd-btn nd-btn-icon glass-surface"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? "Show route planner" : "Collapse route planner"}
              title={sidebarCollapsed ? "Show route planner" : "Expand 3D map"}
            >
              {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
            </button>

            <div className="nd-hud-pill glass-surface" style={{ minWidth: 0 }}>
              <MapPin size={16} color="var(--accent-bright)" aria-hidden="true" style={{ flexShrink: 0 }} />
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: 13,
                    fontWeight: 650,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {activeManeuver?.instruction ||
                    activeRoute?.name ||
                    "Search two real places or click the globe to inspect"}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                  {snapshot.sample
                    ? `${formatCoordinates(
                        snapshot.sample.position.lat,
                        snapshot.sample.position.lng
                      )} · ${formatCompassHeading(snapshot.sample.headingDegrees)}`
                    : "WGS84 Geographic Coordinates Ready"}
                </div>
              </div>
            </div>

            {activeRoute && (
              <div
                className="nd-hud-pill glass-surface"
                aria-label="Live vehicle speed and driving phase"
                style={{ gap: 10 }}
              >
                <Gauge size={16} color="var(--accent-bright)" aria-hidden="true" />
                <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                  <strong style={{ fontSize: 15, fontVariantNumeric: "tabular-nums" }}>
                    {formatSpeed(snapshot.speedMps, units)}
                  </strong>
                  <span
                    className={`nd-badge ${
                      snapshot.drivingPhase === "cornering" || snapshot.drivingPhase === "braking"
                        ? "nd-badge-warning"
                        : snapshot.drivingPhase === "stopped"
                          ? ""
                          : "nd-badge-success"
                    }`}
                  >
                    {PHASE_LABELS[snapshot.drivingPhase]}
                  </span>
                </div>
              </div>
            )}
          </div>

          {activeRoute && (
            <div className="nd-hud-pill glass-surface nd-camera-bar" style={{ gap: 5 }}>
              <Camera size={15} color="var(--accent-bright)" aria-hidden="true" />
              {CAMERA_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => handleCameraPreset(preset.value)}
                  title={`${preset.label} camera (${preset.keyHint})`}
                  style={{
                    minHeight: 32,
                    padding: "0 9px",
                    borderRadius: 999,
                    border: "1px solid var(--border-subtle)",
                    background:
                      snapshot.cameraPreset === preset.value
                        ? "var(--accent)"
                        : "rgba(255,255,255,0.06)",
                    color: "#ffffff",
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Click-to-Reverse-Geocode Floating Card */}
        {inspectedPlace && (
          <div
            className="glass-surface"
            style={{
              position: "absolute",
              left: 16,
              bottom: activeRoute ? 148 : 42,
              zIndex: 18,
              padding: "10px 12px",
              borderRadius: 14,
              maxWidth: 320,
              display: "flex",
              flexDirection: "column",
              gap: 6,
              fontSize: 12,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <strong style={{ fontSize: 12 }}>
                {inspectedPlace.loading
                  ? "Resolving place..."
                  : inspectedPlace.place?.name || "Selected Coordinates"}
              </strong>
              <button
                type="button"
                className="nd-btn nd-btn-icon"
                style={{ width: 26, height: 26, minHeight: 26 }}
                onClick={() => setInspectedPlace(null)}
                aria-label="Close inspected location"
              >
                <X size={13} />
              </button>
            </div>
            <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
              {inspectedPlace.place?.formattedAddress ||
                formatCoordinates(inspectedPlace.point.lat, inspectedPlace.point.lng)}
            </div>
            {!inspectedPlace.loading && (
              <div style={{ display: "flex", gap: 6, marginTop: 2 }}>
                <button
                  type="button"
                  className="nd-chip-btn"
                  onClick={() => {
                    const name =
                      inspectedPlace.place?.name ||
                      `${inspectedPlace.point.lat.toFixed(4)}, ${inspectedPlace.point.lng.toFixed(4)}`;
                    setOriginText(name);
                    setOriginPlace({ name, point: inspectedPlace.point });
                    setInspectedPlace(null);
                  }}
                >
                  Set Origin
                </button>
                <button
                  type="button"
                  className="nd-chip-btn"
                  onClick={() => {
                    const name =
                      inspectedPlace.place?.name ||
                      `${inspectedPlace.point.lat.toFixed(4)}, ${inspectedPlace.point.lng.toFixed(4)}`;
                    setDestinationText(name);
                    setDestinationPlace({ name, point: inspectedPlace.point });
                    setInspectedPlace(null);
                  }}
                >
                  Set Destination
                </button>
              </div>
            )}
          </div>
        )}

        {/* Real CesiumJS 3D Globe */}
        <CesiumViewport
          route={activeRoute}
          sample={snapshot.sample}
          cameraPreset={snapshot.cameraPreset}
          imageryMode={snapshot.imageryMode}
          isPlaying={snapshot.status === "playing"}
          seekVersion={seekVersion}
          onMapClick={handleMapClick}
        />

        {/* Floating Playback Control Dock (Liquid Glass Layer) */}
        {activeRoute && (
          <div className="nd-playback-dock glass-surface" aria-label="Journey playback controls">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: 12,
                color: "var(--text-secondary)",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Eye size={14} color="var(--accent-bright)" />
                <strong>{Math.round(snapshot.progress * 100)}%</strong> ·{" "}
                {formatDistance(snapshot.distanceMeters, units)} /{" "}
                {formatDistance(snapshot.totalDistanceMeters, units)} · Rem:{" "}
                <strong style={{ color: "var(--text-primary)" }}>
                  {formatDistance(snapshot.remainingDistanceMeters, units)}
                </strong>
              </span>
              <span>
                {formatTimecode(snapshot.elapsedSeconds)} /{" "}
                {formatTimecode(snapshot.totalDurationSeconds)} · ETA{" "}
                <strong style={{ color: "var(--text-primary)" }}>
                  {formatDuration(snapshot.remainingSeconds)}
                </strong>
              </span>
            </div>

            <input
              type="range"
              className="nd-timeline"
              min={0}
              max={1000}
              value={Math.round(snapshot.progress * 1000)}
              aria-label="Route journey timeline"
              onChange={(e) => {
                const nextProgress = Number(e.target.value) / 1000;
                setSnapshot(controllerRef.current.seekProgress(nextProgress));
                setSeekVersion((v) => v + 1);
              }}
            />

            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
                flexWrap: "wrap",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="nd-btn nd-btn-primary"
                  onClick={handlePlayPause}
                  aria-label={snapshot.status === "playing" ? "Pause drive" : "Start drive"}
                >
                  {snapshot.status === "playing" ? <Pause size={16} /> : <Play size={16} />}
                  <span>
                    {snapshot.status === "playing"
                      ? "Pause"
                      : snapshot.status === "finished"
                        ? "Replay"
                        : "Play Drive"}
                  </span>
                </button>
                <button
                  type="button"
                  className="nd-btn nd-btn-icon"
                  onClick={handleRestart}
                  aria-label="Restart route"
                  title="Restart route (R)"
                >
                  <RotateCcw size={16} />
                </button>

                {/* Explicit Kinematic vs. Linear Playback Mode Toggle */}
                <div
                  style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                  role="group"
                  aria-label="Simulation physics mode"
                >
                  <Activity size={13} color="var(--accent-bright)" aria-hidden="true" />
                  {(["kinematic", "linear"] as SimulationMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleSimulationMode(mode)}
                      title={
                        mode === "kinematic"
                          ? "Curvature-aware acceleration, cornering slowdown & braking (M)"
                          : "Constant-speed geographic route playback (M)"
                      }
                      style={{
                        minHeight: 30,
                        padding: "0 9px",
                        borderRadius: 999,
                        border: `1px solid ${
                          snapshot.simulationMode === mode
                            ? "var(--accent-bright)"
                            : "var(--border-subtle)"
                        }`,
                        background:
                          snapshot.simulationMode === mode
                            ? "var(--accent-soft)"
                            : "rgba(255,255,255,0.05)",
                        fontSize: 11,
                        fontWeight: 600,
                        textTransform: "capitalize",
                      }}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 11, color: "var(--text-muted)", marginRight: 2 }}>
                  Rate
                </span>
                {PLAYBACK_RATES.map((rate) => (
                  <button
                    key={rate}
                    type="button"
                    onClick={() => setSnapshot(controllerRef.current.setPlaybackRate(rate))}
                    style={{
                      minWidth: 40,
                      minHeight: 34,
                      borderRadius: 999,
                      border: `1px solid ${
                        snapshot.playbackRate === rate
                          ? "var(--accent-bright)"
                          : "var(--border-subtle)"
                      }`,
                      background:
                        snapshot.playbackRate === rate
                          ? "var(--accent-soft)"
                          : "rgba(255,255,255,0.05)",
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    {rate}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

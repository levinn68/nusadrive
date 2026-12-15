"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, LogOut, Save } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import type {
  CameraPreset,
  PlaybackRate,
  PreferredImagery,
  SimulationMode,
  TransportMode,
  UnitSystem,
} from "@/lib/supabase/types";

export default function SettingsPage() {
  const router = useRouter();
  const { user, loading: authLoading, signOut } = useAuth();

  const [displayName, setDisplayName] = useState("");
  const [preferredTransport, setPreferredTransport] = useState<TransportMode>("car");
  const [preferredCamera, setPreferredCamera] = useState<CameraPreset>("follow");
  const [preferredImagery, setPreferredImagery] = useState<PreferredImagery>("auto");
  const [simulationMode, setSimulationMode] = useState<SimulationMode>("kinematic");
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(1);
  const [units, setUnits] = useState<UnitSystem>("metric");

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }

    fetch("/api/preferences")
      .then((res) => res.json())
      .then((data) => {
        if (data.profile?.display_name) setDisplayName(data.profile.display_name);
        if (data.preferences) {
          setPreferredTransport(data.preferences.preferred_transport || "car");
          setPreferredCamera(data.preferences.preferred_camera || "follow");
          setPreferredImagery(data.preferences.preferred_imagery || "auto");
          setSimulationMode(data.preferences.simulation_mode || "kinematic");
          setPlaybackRate(Number(data.preferences.playback_rate || 1) as PlaybackRate);
          setUnits(data.preferences.units || "metric");
        }
      })
      .catch(() => setError("Unable to load preferences."))
      .finally(() => setLoading(false));
  }, [user, authLoading]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: displayName.trim() || undefined,
          preferredTransport,
          preferredCamera,
          preferredImagery,
          simulationMode,
          playbackRate,
          units,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to save settings.");
      } else {
        setSuccess("Account profile and simulation preferences updated.");
      }
    } catch {
      setError("Network error while saving settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    router.push("/");
    router.refresh();
  };

  return (
    <AppShell>
      <div className="nd-page" style={{ maxWidth: 680 }}>
        <div className="nd-page-header">
          <div>
            <div className="nd-eyebrow">Account & Simulation Defaults</div>
            <h1>Settings</h1>
          </div>
          {user && (
            <button type="button" className="nd-btn nd-btn-danger" onClick={handleSignOut}>
              <LogOut size={15} />
              <span>Sign Out</span>
            </button>
          )}
        </div>

        {loading ? (
          <div className="nd-panel">Loading your preferences...</div>
        ) : !user ? (
          <div className="nd-panel">
            Sign in to manage your profile and simulation preferences.
          </div>
        ) : (
          <form onSubmit={handleSave} className="nd-panel" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <div>
              <label htmlFor="settings-email" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                Account Email
              </label>
              <input id="settings-email" className="nd-input" value={user.email || ""} disabled />
            </div>

            <div>
              <label htmlFor="settings-name" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                Display Name
              </label>
              <input
                id="settings-name"
                className="nd-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your display name"
              />
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <div>
                <label htmlFor="pref-transport" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                  Default Travel Profile
                </label>
                <select
                  id="pref-transport"
                  className="nd-select"
                  value={preferredTransport}
                  onChange={(e) => setPreferredTransport(e.target.value as TransportMode)}
                >
                  <option value="car">Car</option>
                  <option value="motorcycle">Motorcycle</option>
                  <option value="bus">Bus</option>
                  <option value="cycling">Cycling</option>
                  <option value="walking">Walking</option>
                </select>
              </div>

              <div>
                <label htmlFor="pref-camera" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                  Default Camera Preset
                </label>
                <select
                  id="pref-camera"
                  className="nd-select"
                  value={preferredCamera}
                  onChange={(e) => setPreferredCamera(e.target.value as CameraPreset)}
                >
                  <option value="cockpit">Cockpit (Driver View)</option>
                  <option value="chase">Chase (Trailing)</option>
                  <option value="follow">Follow (Balanced)</option>
                  <option value="aerial">Aerial (Top-Down)</option>
                  <option value="free">Free Orbit</option>
                </select>
              </div>

              <div>
                <label htmlFor="pref-sim-mode" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                  Default Simulation Mode
                </label>
                <select
                  id="pref-sim-mode"
                  className="nd-select"
                  value={simulationMode}
                  onChange={(e) => setSimulationMode(e.target.value as SimulationMode)}
                >
                  <option value="kinematic">Kinematic Vehicle Simulation</option>
                  <option value="linear">Linear Route Playback</option>
                </select>
              </div>

              <div>
                <label htmlFor="pref-imagery" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                  Preferred Imagery Layer
                </label>
                <select
                  id="pref-imagery"
                  className="nd-select"
                  value={preferredImagery}
                  onChange={(e) => setPreferredImagery(e.target.value as PreferredImagery)}
                >
                  <option value="auto">Auto (Best Available)</option>
                  <option value="photorealistic-3d">Photorealistic 3D Tiles</option>
                  <option value="street-level">Street-Level Panoramas</option>
                </select>
              </div>

              <div>
                <label htmlFor="pref-rate" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                  Default Playback Speed
                </label>
                <select
                  id="pref-rate"
                  className="nd-select"
                  value={playbackRate}
                  onChange={(e) => setPlaybackRate(Number(e.target.value) as PlaybackRate)}
                >
                  <option value={0.5}>0.5x</option>
                  <option value={1}>1x</option>
                  <option value={2}>2x</option>
                  <option value={4}>4x</option>
                </select>
              </div>

              <div>
                <label htmlFor="pref-units" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                  Distance & Speed Units
                </label>
                <select
                  id="pref-units"
                  className="nd-select"
                  value={units}
                  onChange={(e) => setUnits(e.target.value as UnitSystem)}
                >
                  <option value="metric">Metric (km / km/h)</option>
                  <option value="imperial">Imperial (mi / mph)</option>
                </select>
              </div>
            </div>

            {error && (
              <div className="nd-alert nd-alert-error" role="alert">
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="nd-alert nd-alert-success" role="status">
                <CheckCircle2 size={16} />
                <span>{success}</span>
              </div>
            )}

            <button type="submit" className="nd-btn nd-btn-primary" disabled={saving}>
              <Save size={15} />
              <span>{saving ? "Saving..." : "Save Preferences"}</span>
            </button>
          </form>
        )}
      </div>
    </AppShell>
  );
}

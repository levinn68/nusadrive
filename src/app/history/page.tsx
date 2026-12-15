"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Clock, MapPin, Play, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { formatDuration } from "@/lib/format";

interface SessionItem {
  id: string;
  saved_route_id: string | null;
  status: string;
  progress: number;
  elapsed_seconds: number;
  camera_mode: string;
  imagery_mode: string;
  started_at: string;
  finished_at: string | null;
  saved_routes: {
    name: string;
    origin_name: string;
    destination_name: string;
  } | null;
}

interface RecentSearchItem {
  id: string;
  query: string;
  placeName: string;
  formattedAddress: string | null;
  createdAt: string;
}

export default function HistoryPage() {
  const { user, loading: authLoading } = useAuth();
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [searches, setSearches] = useState<RecentSearchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      setLoading(false);
      return;
    }

    async function loadHistory() {
      setLoading(true);
      setError(null);
      try {
        const [sessRes, searchRes] = await Promise.all([
          fetch("/api/sessions"),
          fetch("/api/recent-searches"),
        ]);
        if (sessRes.ok) {
          const data = await sessRes.json();
          setSessions(data.sessions ?? []);
        }
        if (searchRes.ok) {
          const data = await searchRes.json();
          setSearches(data.searches ?? []);
        }
      } catch {
        setError("Unable to load history right now.");
      } finally {
        setLoading(false);
      }
    }

    loadHistory();
  }, [user, authLoading]);

  const handleClearSearches = async () => {
    const res = await fetch("/api/recent-searches", { method: "DELETE" });
    if (res.ok) {
      setSearches([]);
    }
  };

  return (
    <AppShell>
      <div className="nd-page">
        <div className="nd-page-header">
          <div>
            <div className="nd-eyebrow">Activity Log</div>
            <h1>Driving History & Recent Searches</h1>
          </div>
        </div>

        {!authLoading && !user ? (
          <div className="nd-panel" style={{ padding: 28, textAlign: "center" }}>
            <p style={{ margin: "0 0 14px", color: "var(--text-secondary)" }}>
              Sign in to track your virtual driving sessions and recent place searches.
            </p>
            <Link href="/auth?next=/history" className="nd-btn nd-btn-primary">
              Sign In
            </Link>
          </div>
        ) : (
          <>
            {error && (
              <div className="nd-alert nd-alert-error">
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            <section className="nd-panel">
              <div className="nd-panel-title">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                  <Clock size={16} color="var(--accent-bright)" />
                  Simulation Sessions ({sessions.length})
                </span>
              </div>

              {loading ? (
                <p style={{ color: "var(--text-muted)", fontSize: 13 }}>Loading sessions...</p>
              ) : sessions.length === 0 ? (
                <p style={{ color: "var(--text-muted)", fontSize: 13 }}>
                  No virtual drive sessions recorded yet. Start playback on any route to log your
                  first drive.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {sessions.map((s) => (
                    <div
                      key={s.id}
                      style={{
                        padding: 14,
                        borderRadius: 14,
                        background: "var(--bg-surface)",
                        border: "1px solid var(--border-subtle)",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 12,
                        flexWrap: "wrap",
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 14 }}>
                          {s.saved_routes?.name || "Ad-hoc Virtual Drive"}
                        </strong>
                        <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 3 }}>
                          Progress: {Math.round(Number(s.progress) * 100)}% · Elapsed:{" "}
                          {formatDuration(Number(s.elapsed_seconds))} · Camera: {s.camera_mode} ·
                          Imagery: {s.imagery_mode}
                        </div>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <span className="nd-badge" style={{ textTransform: "capitalize" }}>
                          {s.status}
                        </span>
                        {s.saved_route_id && (
                          <Link
                            href={`/?routeId=${s.saved_route_id}`}
                            className="nd-btn"
                            style={{ minHeight: 34, padding: "0 10px", fontSize: 12 }}
                          >
                            <Play size={13} />
                            <span>Drive Again</span>
                          </Link>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="nd-panel">
              <div className="nd-panel-title">
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                  <MapPin size={16} color="var(--accent-bright)" />
                  Recent Place Searches ({searches.length})
                </span>
                {searches.length > 0 && (
                  <button
                    type="button"
                    className="nd-btn"
                    style={{ minHeight: 34, fontSize: 12 }}
                    onClick={handleClearSearches}
                  >
                    <Trash2 size={14} />
                    <span>Clear Searches</span>
                  </button>
                )}
              </div>

              {loading ? (
                <p style={{ color: "var(--text-muted)", fontSize: 13 }}>Loading searches...</p>
              ) : searches.length === 0 ? (
                <p style={{ color: "var(--text-muted)", fontSize: 13 }}>
                  No recent place searches yet.
                </p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {searches.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        padding: "10px 12px",
                        borderRadius: 12,
                        background: "var(--bg-surface)",
                        border: "1px solid var(--border-subtle)",
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{item.placeName}</div>
                      {item.formattedAddress && (
                        <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                          {item.formattedAddress}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </AppShell>
  );
}

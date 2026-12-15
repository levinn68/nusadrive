"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Edit3,
  Globe,
  Lock,
  Play,
  Route as RouteIcon,
  Search,
  Trash2,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { formatDistance, formatDuration } from "@/lib/format";

interface SerializedSavedRoute {
  id: string;
  isOwner: boolean;
  name: string;
  originName: string;
  destinationName: string;
  travelMode: string;
  distanceMeters: number;
  durationSeconds: number;
  provider: string;
  isPublic: boolean;
  createdAt: string;
}

export default function SavedRoutesPage() {
  const { user, loading: authLoading } = useAuth();
  const [scope, setScope] = useState<"mine" | "public">("mine");
  const [query, setQuery] = useState("");
  const [routes, setRoutes] = useState<SerializedSavedRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      setScope("public");
    }
  }, [authLoading, user]);

  const fetchRoutes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const url = `/api/saved-routes?scope=${scope}&q=${encodeURIComponent(query.trim())}`;
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Unable to load saved routes.");
        setRoutes([]);
      } else {
        setRoutes(data.routes ?? []);
      }
    } catch {
      setError("Network error while loading saved routes.");
    } finally {
      setLoading(false);
    }
  }, [scope, query]);

  useEffect(() => {
    if (!authLoading) {
      fetchRoutes();
    }
  }, [authLoading, fetchRoutes]);

  const handleRename = async (id: string) => {
    if (!editName.trim()) return;
    const res = await fetch(`/api/saved-routes/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: editName.trim() }),
    });
    if (res.ok) {
      setEditingId(null);
      fetchRoutes();
    }
  };

  const handleTogglePublic = async (route: SerializedSavedRoute) => {
    const res = await fetch(`/api/saved-routes/${route.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPublic: !route.isPublic }),
    });
    if (res.ok) {
      fetchRoutes();
    }
  };

  const handleDelete = async (id: string) => {
    const res = await fetch(`/api/saved-routes/${id}`, { method: "DELETE" });
    if (res.ok) {
      setConfirmDeleteId(null);
      fetchRoutes();
    }
  };

  return (
    <AppShell>
      <div className="nd-page">
        <div className="nd-page-header">
          <div>
            <div className="nd-eyebrow">Geospatial Library</div>
            <h1>Saved Routes</h1>
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            {user && (
              <button
                type="button"
                className={`nd-btn ${scope === "mine" ? "nd-btn-primary" : ""}`}
                onClick={() => setScope("mine")}
              >
                My Routes
              </button>
            )}
            <button
              type="button"
              className={`nd-btn ${scope === "public" ? "nd-btn-primary" : ""}`}
              onClick={() => setScope("public")}
            >
              Public Routes
            </button>
            <Link href="/" className="nd-btn">
              <RouteIcon size={15} />
              <span>Plan New Route</span>
            </Link>
          </div>
        </div>

        <div style={{ position: "relative", maxWidth: 420 }}>
          <input
            type="search"
            className="nd-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter routes by title, origin, or destination"
            style={{ paddingLeft: 38 }}
          />
          <Search
            size={15}
            color="var(--text-muted)"
            style={{ position: "absolute", left: 13, top: "50%", transform: "translateY(-50%)" }}
          />
        </div>

        {error && (
          <div className="nd-alert nd-alert-warning" role="alert">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="nd-panel">Loading saved routes...</div>
        ) : routes.length === 0 ? (
          <div className="nd-panel" style={{ textAlign: "center", padding: 36 }}>
            <p style={{ margin: "0 0 12px", color: "var(--text-secondary)" }}>
              {scope === "mine"
                ? "You have not saved any real-world routes yet."
                : "No public routes have been shared yet."}
            </p>
            <Link href="/" className="nd-btn nd-btn-primary">
              Explore & Plan a Route
            </Link>
          </div>
        ) : (
          <div className="nd-grid-cards">
            {routes.map((route) => (
              <article
                key={route.id}
                className="nd-panel"
                style={{ display: "flex", flexDirection: "column", gap: 12 }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                  {editingId === route.id ? (
                    <div style={{ display: "flex", gap: 6, flex: 1 }}>
                      <input
                        type="text"
                        className="nd-input"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        style={{ minHeight: 36 }}
                      />
                      <button
                        type="button"
                        className="nd-btn nd-btn-primary"
                        style={{ minHeight: 36 }}
                        onClick={() => handleRename(route.id)}
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <h2 style={{ margin: 0, fontSize: 16 }}>{route.name}</h2>
                  )}
                  <span className={`nd-badge ${route.isPublic ? "nd-badge-accent" : ""}`}>
                    {route.isPublic ? <Globe size={12} /> : <Lock size={12} />}
                    {route.isPublic ? "Public" : "Private"}
                  </span>
                </div>

                <div style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.5 }}>
                  <div>From: {route.originName}</div>
                  <div>To: {route.destinationName}</div>
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <span className="nd-badge">{formatDistance(route.distanceMeters)}</span>
                  <span className="nd-badge">{formatDuration(route.durationSeconds)}</span>
                  <span className="nd-badge" style={{ textTransform: "capitalize" }}>
                    {route.travelMode}
                  </span>
                </div>

                <div style={{ display: "flex", gap: 8, marginTop: "auto", flexWrap: "wrap" }}>
                  <Link href={`/?routeId=${route.id}`} className="nd-btn nd-btn-primary" style={{ flex: 1 }}>
                    <Play size={14} />
                    <span>Drive Route</span>
                  </Link>

                  {route.isOwner && (
                    <>
                      <button
                        type="button"
                        className="nd-btn"
                        title="Rename route"
                        onClick={() => {
                          setEditingId(route.id);
                          setEditName(route.name);
                        }}
                      >
                        <Edit3 size={14} />
                      </button>
                      <button
                        type="button"
                        className="nd-btn"
                        title={route.isPublic ? "Make private" : "Make public"}
                        onClick={() => handleTogglePublic(route)}
                      >
                        {route.isPublic ? <Lock size={14} /> : <Globe size={14} />}
                      </button>
                      {confirmDeleteId === route.id ? (
                        <button
                          type="button"
                          className="nd-btn nd-btn-danger"
                          onClick={() => handleDelete(route.id)}
                        >
                          Confirm Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="nd-btn"
                          title="Delete route"
                          onClick={() => setConfirmDeleteId(route.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

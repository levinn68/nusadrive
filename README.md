<!--
NUSADRIVE
Real World. Virtual Drive.
-->

<div align="center">

<img src="assets/nusadrive-hero.svg" alt="NUSADRIVE — Real World. Virtual Drive." width="100%" />

<br />

# NUSADRIVE

### Real World. Virtual Drive.

**Turn real-world geography into an explorable 3D virtual journey.**

[Overview](#-what-is-nusadrive) · [Architecture](#-architecture) · [Status](#-implementation-status) · [Run Locally](#-run-locally)

<br />

![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)
![React](https://img.shields.io/badge/React-19-149eca?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)
![CesiumJS](https://img.shields.io/badge/3D-CesiumJS-6cad3c)
![Supabase](https://img.shields.io/badge/Backend-Supabase%20%2B%20PostGIS-3ecf8e)

</div>

---

## What is NUSADRIVE?

NUSADRIVE is a **real-world geospatial exploration and virtual driving platform**. Search actual cities, roads, or landmarks, compute mapped road-network routes, inspect imagery layer availability, and play a synchronized 3D virtual journey along real WGS84 coordinates.

## Architecture

```mermaid
flowchart LR
    A["Place Search (/api/places/search)"] --> B["OSRM Road Routing (/api/routes)"]
    B --> C["RouteSampler (Geodesic WGS84)"]
    B --> D["Imagery Coverage (/api/imagery/coverage)"]
    C --> E["PlaybackController (0.5x–4x)"]
    E --> F["CesiumJS 3D Viewport (Follow / Chase / Aerial)"]
    B --> G["Supabase + PostGIS (Saved Routes, Sessions, Preferences)"]
```

## Implementation Status

| Capability | Status | Details |
|---|---|---|
| Real Place Search (`GET /api/places/search`) | Implemented | OpenStreetMap Nominatim adapter with rate limiting & Zod validation |
| Real Road-Network Routing (`POST /api/routes`) | Implemented | OSRM adapter with alternatives, turn-by-turn maneuvers, and GeoJSON LineStrings |
| CesiumJS 3D Geographic Viewport | Implemented | Real OpenStreetMap WGS84 globe + optional Cesium Ion terrain/OSM 3D buildings & Google Photorealistic 3D Tiles |
| Route-Following Playback Cockpit | Implemented | Drift-free `PlaybackController`, geodesic `RouteSampler`, `0.5x/1x/2x/4x`, timeline scrubbing, `follow`/`chase`/`aerial` camera presets, fullscreen |
| Honest Imagery Coverage (`POST /api/imagery/coverage`) | Implemented | Clearly distinguishes Photorealistic 3D Tiles, Street-Level metadata, and OpenStreetMap fallback |
| Supabase Auth & User Persistence | Implemented | Cookie-based `@supabase/ssr` auth (`/auth`), PostGIS `saved_routes` (`/routes`), `simulation_sessions` & `recent_searches` (`/history`), `profiles` & `user_preferences` (`/settings`) with hardened RLS |

## Run Locally

### Requirements

- Node.js 20+ (LTS recommended)
- npm

### Setup

```bash
git clone https://github.com/levinn68/nusadrive.git
cd nusadrive
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Environment Variables

Place search, OSRM routing, and the OpenStreetMap 3D globe work out of the box. Configure optional provider keys as needed (never commit real secrets):

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL for auth, saved routes, history, and preferences |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable/anon key |
| `NEXT_PUBLIC_CESIUM_ION_TOKEN` | Optional Cesium ion token for World Terrain & OSM 3D Buildings |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Optional browser key for Google Photorealistic 3D Tiles |
| `GOOGLE_MAPS_SERVER_KEY` | Optional server-only key for Street View metadata coverage checks |
| `ROUTING_BASE_URL` | Optional custom OSRM server (defaults to `https://router.project-osrm.org`) |
| `GEOCODING_BASE_URL` | Optional custom Nominatim server (defaults to `https://nominatim.openstreetmap.org`) |

### Verification Commands

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

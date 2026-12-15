<!--
NUSADRIVE
Real World. Virtual Drive.
-->

<div align="center">

<img src="assets/nusadrive-hero.svg" alt="NUSADRIVE — Real World. Virtual Drive." width="100%" />

<br />

# NUSADRIVE

### Real World. Virtual Drive.

**Turn real-world geography into an explorable virtual journey.**

[Overview](#-what-is-nusadrive) · [Experience](#-the-experience) · [How-it-works](#-how-it-works) · [Technology](#-technology) · [Roadmap](#-roadmap)

<br />

![Next.js](https://img.shields.io/badge/Next.js-15-black?logo=next.js)
![React](https://img.shields.io/badge/React-19-149eca?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)
![CesiumJS](https://img.shields.io/badge/3D-CesiumJS-6cad3c)
![Status](https://img.shields.io/badge/status-early%20development-orange)

</div>

---

## 🌍 What is NUSADRIVE?

NUSADRIVE is a **real-world geospatial exploration and virtual driving platform**. It is being built to transform real places and mapped road networks into interactive journeys that users can explore from a browser.

Choose two real-world locations, build a route along mapped roads, and experience that journey through a 3D geographic environment. Instead of treating the map as a static picture, NUSADRIVE treats it as the foundation for a journey.

The long-term vision is a digital-twin-inspired driving experience: a bridge between real-world geography and virtual exploration.

> **Not another racing game. Not just a map. A new way to experience the journey between places.**

## ✨ The experience

<table>
<tr>
<td width="50%">
<h3>01 · Explore real places</h3>
Search for cities, addresses, landmarks, and destinations. Turn a place name into geographic coordinates.
</td>
<td width="50%">
<h3>02 · Build a real route</h3>
Connect an origin and destination using mapped road-network data, with route geometry as the journey foundation.
</td>
</tr>
<tr>
<td width="50%">
<h3>03 · Enter the 3D world</h3>
View the route in a geographic 3D scene where imagery and terrain coverage are available.
</td>
<td width="50%">
<h3>04 · Play the journey</h3>
Move a camera along the route, control playback, change speed, and follow journey progress.
</td>
</tr>
</table>

## 🧭 How it works

The intended journey pipeline:

```mermaid
flowchart LR
    A["Search a place"] --> B["Geocode to coordinates"]
    B --> C["Request road route"]
    C --> D["Normalize route geometry"]
    D --> E["Render route in 3D"]
    E --> F["Sample route distance"]
    F --> G["Move camera along journey"]
    G --> H["Progress & playback controls"]
```

### A closer look at the simulation

NUSADRIVE separates geographic data, route logic, and camera playback. This makes it possible to improve each layer without pretending that a 3D map is automatically a complete driving-game engine.

```mermaid
flowchart TB
    subgraph INPUT["USER INPUT"]
      P["Origin & destination"]
      M["Travel profile"]
    end
    subgraph GEO["GEOSPATIAL SERVICES"]
      GEO1["Geocoding"]
      ROUTE["Routing provider"]
      COVER["Imagery coverage check"]
    end
    subgraph CORE["NUSADRIVE JOURNEY CORE"]
      NORMAL["Route normalization"]
      SAMPLE["Cumulative-distance sampler"]
      CAMERA["Camera rig & heading"]
      STATE["Playback state & progress"]
    end
    subgraph VIEW["VISUAL EXPERIENCE"]
      CESIUM["CesiumJS 3D viewport"]
      OVERLAY["Route & journey overlays"]
      UI["Controls, distance & progress"]
    end
    P --> GEO1
    M --> ROUTE
    GEO1 --> ROUTE
    ROUTE --> NORMAL
    NORMAL --> SAMPLE
    NORMAL --> COVER
    SAMPLE --> CAMERA
    CAMERA --> CESIUM
    COVER --> CESIUM
    NORMAL --> OVERLAY
    STATE <--> SAMPLE
    STATE --> UI
    CESIUM --> OVERLAY
```

## 🗺️ Understanding the real world

Not all geographic imagery represents the same thing. NUSADRIVE is designed to distinguish between these layers:

| Layer | What it represents |
|---|---|
| **Photorealistic 3D** | Aerial or oblique 3D tiles and reconstructed geographic surfaces, where provider coverage exists. |
| **Street-level imagery** | Actual captured panoramas, available only on supported roads and locations. |
| **Road network** | Mapped road geometry used for route calculation and journey progression. |
| **Simulation camera** | A virtual camera moving along route geometry. It is not proof of a real driver's-eye view. |

Coverage, capture dates, licensing, attribution, and provider terms matter. Missing imagery must be shown as missing, never silently replaced with invented real-world detail.

## 🧩 Technology

| Layer | Technology / direction |
|---|---|
| Web application | Next.js App Router, React, TypeScript |
| Geographic rendering | CesiumJS |
| Geographic data | OpenStreetMap and compatible data providers |
| Routing | OSRM prototype or another suitable routing provider |
| 3D imagery | Google Photorealistic 3D Tiles candidate, subject to coverage and provider requirements |
| Persistence | Supabase / PostgreSQL with PostGIS planned for spatial data |
| API layer | Next.js / Node.js server-side routes |

Provider selection is subject to technical validation, coverage, terms of service, attribution, quotas, and billing. A technology listed here is not necessarily fully integrated yet.

## 🚧 Current development status

NUSADRIVE is in **early development**. The repository currently contains a Next.js interface, initial simulation-related types and route-sampling code, product specifications, and an evolving technical foundation.

The current interface is still a visual prototype. Live geocoding, production routing, imagery-provider integration, persistent user data, and a complete driving simulation are **not yet configured end-to-end**.

| Capability | Current status |
|---|---|
| Web interface foundation | In repository |
| Product & technical specifications | In repository |
| Route-sampling foundation | Initial implementation |
| Live place search | Not configured |
| Production route service | Not configured |
| Live photorealistic 3D imagery | Not configured |
| Street panorama sequencing | Planned |
| Persistent accounts and saved journeys | Planned |
| Full vehicle physics | Not an MVP requirement |

## 🛣️ Roadmap

- [ ] **Phase 0 — Provider validation:** verify 3D tile and street imagery coverage, licensing, billing, attribution, and browser support.
- [ ] **Phase 1 — Core journey:** geocoding, routing, Cesium viewer, route overlay, route sampling, camera playback, and controls.
- [ ] **Phase 2 — Product quality:** responsive UX, route instructions, failure states, attribution, rate limits, and usage monitoring.
- [ ] **Phase 3 — Street-level journeys:** coverage lookup, panorama sequencing, and transparent gap handling.
- [ ] **Phase 4 — Connected experience:** accounts, saved routes, sharing, travel profiles, and optional licensed traffic data.

## 🚀 Run locally

### Requirements

- Node.js (current LTS recommended)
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

### Environment variables

Configure only the providers you have enabled. Never commit real API keys or service-role secrets.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_CESIUM_ION_TOKEN` | Browser token for Cesium ion assets, if used |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | Restricted browser key, if Google Maps services are used client-side |
| `GOOGLE_MAPS_SERVER_KEY` | Server-only Google Maps key |
| `ROUTING_BASE_URL` | Routing service endpoint |
| `GEOCODING_BASE_URL` | Geocoding service endpoint |
| `DATABASE_URL` | Server-side database connection string |

## 📚 Project documentation

- [Product Requirements](docs/PRD.md)
- [Technical Architecture](docs/TECHNICAL_ARCHITECTURE.md)
- [Simulation Engine](docs/SIMULATION_ENGINE.md)
- [API Contracts](docs/API_CONTRACTS.md)
- [Roadmap](docs/ROADMAP.md)
- [Risks & Compliance](docs/RISKS_AND_COMPLIANCE.md)
- [UI/UX Specification](docs/UI_UX_SPEC.md)

## 🧭 Product principles

1. **Geography first.** Routes must follow real mapped road geometry.
2. **Be honest about coverage.** 3D tiles, street panoramas, and road data are different sources.
3. **No fabricated reality.** Never present generated or missing details as captured real-world imagery.
4. **Respect the providers.** Follow licensing, attribution, caching, privacy, quota, and billing requirements.
5. **Build the journey, not just the screenshot.** Prioritize a reliable end-to-end experience over decorative demos.

---

<div align="center">

### NUSADRIVE

**Real World. Virtual Drive.**

*Explore the world, one journey at a time.*

</div>

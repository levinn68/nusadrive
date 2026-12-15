# NUSADRIVE — Phase 3 Engineering Report

**Product:** NUSADRIVE (*Real World. Virtual Drive.*)  
**Repository:** `https://github.com/levinn68/nusadrive`  
**Branch:** `main`  
**Phase 2 Baseline Commits:** `b0596fb`, `92a8fa0`, `668c8bc`, `e65ea43`  
**Phase 3 Code Commits:** `8c3f6b4`, `2fd57b1`, `39cc8d1` (+ this report commit)  
**Date:** December 15, 2026  

---

## 1. Executive Summary

Phase 3 evolves NUSADRIVE from a Phase 2 linear-playback geospatial prototype into a production-hardened virtual driving and geospatial intelligence platform while preserving the existing hybrid architecture (**Next.js 15 + React 19 + TypeScript + CesiumJS + Supabase/PostGIS + modular Rust Axum/Tokio engine**).

Key Phase 3 outcomes:
- **Realistic Kinematic Driving Engine:** Replaced linear-only route playback with a two-pass curvature-constrained kinematic velocity solver (`car`, `motorcycle`, `bus`, `cycling`, `walking`) implemented in both Rust (`simulation-engine`) and TypeScript (`src/lib/simulation/kinematic-profile.ts`), with an explicit UI toggle between **Kinematic** and **Linear** modes.
- **5-Mode CesiumJS Camera Rig:** Added **Cockpit**, **Chase**, **Follow**, **Aerial**, and **Free Orbit** presets with smooth pitch/range/heading interpolation, terrain-collision mitigation, and non-intrusive manual orbit control.
- **Rust Geospatial Intelligence & Containerization:** Added signed turn-angle geometry, vertex curvature estimation, route continuity evaluation, sharp-turn detection, adaptive curvature-aware sampling, Bearer-protected `/v1/routes/analyze` and `/v1/simulation/kinematics` endpoints, and a multi-stage non-root `rust-engine/Dockerfile`.
- **Reverse Geocoding & API Hardening:** Added `GET /api/places/reverse` (Nominatim with 4-decimal cache, retry, and rate limiting), SSRF cloud-metadata/private-IP URL validation in `src/lib/env.ts`, `50,000`-coordinate bounds and pagination on saved routes/sessions, `GET /api/sessions/[id]` session recovery, and `400` rejection of empty `PATCH` payloads.
- **Live Additive Supabase Migration:** Applied `20261215180000_phase3_camera_and_simulation_modes.sql` to live project `cnjkpeiufjuyxntfahrm` (`ap-southeast-1`), widening camera constraints to 5 modes and adding `simulation_mode` (`kinematic` | `linear`).
- **Verification:** `cargo fmt`, `cargo clippy -D warnings`, **19/19 Rust tests**, `npm run typecheck`, `npm run lint`, **30/30 Vitest tests**, production `cargo build --release` + `npm run build`, Criterion benchmarks, and **8/8 live local E2E smoke tests** all passed. Browser WebGL rendering in this sandbox VM is blocked by enterprise Chromium URL policy and documented honestly in Section 14.

---

## 2. Phase A Audit Findings & Severity Classification

Before making changes, the existing `main` branch (`b0596fb`, `92a8fa0`, `668c8bc`, `e65ea43`) and `NUSADRIVE_NEXT_PHASE_REPORT.md` were audited end-to-end.

| Severity | Finding | Resolution in Phase 3 |
|---|---|---|
| **Critical** | None identified on Phase 2 baseline (RLS, SSR auth, and Bearer engine auth were intact). | Preserved all Phase 2 security invariants and verified via live health/auth checks. |
| **High** | **Linear-only virtual driving:** Playback moved at constant speed regardless of sharp turns, intersections, or start/stop deceleration. | Implemented two-pass curvature-constrained kinematic solver in Rust and TypeScript with transport-mode physics envelopes. |
| **High** | **Missing SSRF / cloud-metadata host protection** on configurable external provider URLs (`OSRM_BASE_URL`, `NOMINATIM_BASE_URL`, `RUST_ENGINE_URL`). | Added `isSafeExternalProviderUrl` in `src/lib/env.ts` blocking metadata hosts (`169.254.169.254`, `metadata.google.internal`, `100.100.100.200`), loopback/RFC1918/link-local ranges, and embedded credentials. |
| **High** | **Missing coordinate upper bound** on `POST /api/saved-routes`, allowing oversized GeoJSON payloads. | Enforced `50,000`-coordinate ceiling on saved routes and shared `2..200,000` vertex bounds in Rust API. |
| **Medium** | **Limited camera system (3 modes only)** and potential terrain clipping at low pitch angles; no Free Orbit or Cockpit view. | Implemented 5-mode camera rig (`cockpit`, `chase`, `follow`, `aerial`, `free`), `enableCollisionDetection = true`, `minimumZoomDistance = 12`, and target height floor `>= 4.5m`. |
| **Medium** | **No route intelligence in Rust engine:** No curvature estimation, discontinuity detection, turn classification, or adaptive sampling. | Added `geospatial`, `route-engine`, and `simulation-engine` Phase 3 modules plus `/v1/routes/analyze` and `/v1/simulation/kinematics`. |
| **Medium** | **Empty `PATCH` payloads accepted** on `/api/sessions/[id]`; no `GET /api/sessions/[id]` recovery endpoint; no pagination metadata on list routes. | Rejected empty `PATCH` with HTTP `400`, added `GET /api/sessions/[id]`, and added `limit`/`offset` pagination to `/api/saved-routes` and `/api/sessions`. |
| **Medium** | **No reverse geocoding API** for interactive map picking. | Added `reverseGeocode` + `GET /api/places/reverse` with Zod validation, 4-decimal caching, retries, and `30 req/min` rate limiting. |
| **Low** | **HUD telemetry gaps:** Missing live speedometer, driving phase indicator, remaining distance, and ETA. | Added speedometer (`km/h` / `mph`), driving phase pill, remaining distance, ETA, and click-to-reverse-geocode card in `ExploreWorkspace.tsx`. |
| **Low** | **No containerization for Rust sidecar:** Deployment required manual `cargo build`. | Added multi-stage non-root `rust-engine/Dockerfile` with `/health` check. |

---

## 3. Architecture Evolution

NUSADRIVE retains its clean hybrid architecture with clear separation of concerns:

```
┌──────────────────────────────────────────────────────────────────────┐
│ Next.js 15 App Router + React 19 + Liquid Glass Cockpit              │
│  ├─ CesiumJS 3D Viewport (5-mode camera, terrain floor, map picking) │
│  ├─ PlaybackController (Kinematic / Linear modes, live telemetry)    │
│  └─ Route/API Layer (Zod validation, SSRF guards, rate limiting)     │
└───────────────┬──────────────────────────────────┬───────────────────┘
                │ Bearer Token (Internal HTTP)     │ SSR Auth + RLS
                ▼                                  ▼
┌───────────────────────────────────┐  ┌───────────────────────────────┐
│ Rust Axum/Tokio Engine Sidecar    │  │ Supabase PostgreSQL + PostGIS │
│  ├─ geospatial (curvature, gaps)  │  │  ├─ saved_routes              │
│  ├─ route-engine (turns, RDP)     │  │  ├─ simulation_sessions       │
│  └─ simulation-engine (kinematic) │  │  └─ user_preferences          │
└───────────────────────────────────┘  └───────────────────────────────┘
```

- **Graceful Fallback Preserved:** If `RUST_ENGINE_URL` is unreachable or unconfigured, Next.js falls back cleanly to the TypeScript routing and kinematic simulation implementations without breaking core playback.
- **Wire Contract Alignment:** During live E2E smoke testing, a schema mismatch between Rust's wrapped `profile` / `position` / `maxSegmentGapMeters` responses and the TypeScript client was detected and resolved in Commit `2fd57b1` and Commit `39cc8d1`.

---

## 4. Realistic Virtual Driving Engine

To maintain strict engineering clarity, NUSADRIVE explicitly distinguishes three fidelity tiers:

1. **Linear Geographic Playback (`linear` mode):**
   - Interpolates vehicle position along the route polyline at a constant base speed scaled by the user's speed multiplier (`0.5x`–`4x`).
   - Useful for rapid route previews and deterministic scrubbing.
2. **Two-Pass Curvature-Constrained Kinematic Simulation (`kinematic` mode — Default):**
   - Computes local path curvature $\kappa$ at each vertex using signed turn angles and transition arcs clamped to $\le 35.0\text{ m}$.
   - Derives a cornering speed limit $v_{\text{corner}} = \sqrt{a_{\text{lat,max}} / |\kappa|}$ bounded by transport-mode envelopes (`car`, `motorcycle`, `bus`, `cycling`, `walking`).
   - Runs a **forward acceleration pass** ($v_{i+1} = \min(v_{\text{limit}}, \sqrt{v_i^2 + 2 a_{\text{accel}} \Delta s})$) followed by a **backward braking pass** ($v_i = \min(v_i, \sqrt{v_{i+1}^2 + 2 a_{\text{brake}} \Delta s})$) with zero-velocity boundary conditions at departure and arrival.
   - Classifies live motion into `stopped`, `accelerating`, `cruising`, `braking`, or `cornering`, and exposes live `speedMps`, `accelerationMps2`, `curvatureRadPerM`, and `remainingDistanceMeters`.
   - Switching between `kinematic` and `linear` preserves the user's current route progress.
3. **Full Rigid-Body Vehicle Physics (Not Implemented — Out of Scope for Phase 3):**
   - Does **not** simulate tire slip curves (Pacejka), suspension spring-damper dynamics, drivetrain torque maps, collision rigid bodies, or aerodynamic drag forces.

---

## 5. 5-Mode CesiumJS Camera System & Terrain Mitigation

`src/components/CesiumViewport.tsx` and `rust-engine/crates/simulation-engine/src/lib.rs` support five synchronized camera presets:

| Mode | Shortcut | Pitch / Range Profile | Behavior |
|---|---|---|---|
| **Cockpit** | `1` | `-7.5°` pitch, `22 m` range | Low forward-looking driver perspective aligned to smoothed heading. |
| **Chase** | `2` | Dynamic close trailing camera | Tracks behind the vehicle with smooth heading/pitch interpolation. |
| **Follow** | `3` | Elevated trailing perspective | Wider contextual view of surrounding road geometry. |
| **Aerial** | `4` | High-altitude top-down overview | Macro geographic awareness of route corridor. |
| **Free Orbit** | `5` | `-35°` pitch, `220 m` initial range | Initializes once, then yields full control to manual mouse/touch orbit without fighting user input. |

**Terrain-Clipping Mitigation:**
- Enabled `scene.screenSpaceCameraController.enableCollisionDetection = true`.
- Enforced `minimumZoomDistance = 12` meters.
- Clamped camera look-at target altitude floor to `>= 4.5 m` above ellipsoid/terrain to prevent underground camera clipping on steep grades or low-pitch Cockpit views.

---

## 6. Rust Engine Phase 3 Modules & HTTP Endpoints

Delivered in Commit `8c3f6b4`:
- **`crates/geospatial/src/lib.rs`:**
  - `signed_turn_angle_degrees`: Signed bearing delta in `[-180°, 180°]`.
  - `estimate_vertex_curvatures`: Curvature $\kappa$ ($\text{rad/m}$) with transition arc clamped to $\le 35.0\text{ m}$.
  - `RouteContinuityReport` & `evaluate_continuity`: Detects teleport/gap discontinuities and reports `is_continuous`, `max_segment_gap_meters`, and `discontinuity_indices`.
- **`crates/route-engine/src/lib.rs`:**
  - `DetectedTurn`, `TurnSeverity` (`gentle`, `moderate`, `sharp`, `hairpin`), `detect_turns`.
  - `check_continuity`, `sample_adaptive` (denser sampling through high-curvature arcs), and `curvature_rad_per_m` on `RouteSample`.
  - Extended `ProcessedRouteSummary` with `continuity` and `sharp_turn_count`.
- **`crates/simulation-engine/src/lib.rs`:**
  - `simulate_kinematic_drive` (`KinematicConfig`, `KinematicSample`, `KinematicPhase`, `KinematicProfileResult`).
  - Added `CameraPreset::Cockpit` and `CameraPreset::Free`.
- **`services/api/src/main.rs`:**
  - `POST /v1/routes/analyze` (Bearer-protected): Returns continuity report, detected turns, and route summary.
  - `POST /v1/simulation/kinematics` (Bearer-protected): Computes full kinematic velocity/phase profile.
  - `POST /v1/routes/sample`: Added adaptive sampling support.
  - Shared `validate_vertex_bounds` enforcing `2..=200,000` vertices across endpoints.
- **`rust-engine/Dockerfile`:**
  - Multi-stage build (`rust:1.85-slim-bookworm` -> `debian:bookworm-slim`), non-root user `nusadrive`, built-in `HEALTHCHECK` against `/health`.

---

## 7. Geospatial Intelligence & Reverse Geocoding

- **Reverse Geocoding (`src/lib/geospatial/geocoding.ts`, `src/app/api/places/reverse/route.ts`):**
  - `GET /api/places/reverse?lat=...&lng=...` validates coordinates with Zod (`lat ∈ [-90, 90]`, `lng ∈ [-180, 180]`), enforces `30 req/min` rate limiting, caches results keyed to 4 decimal places (~11 m resolution), retries transient `502`–`504` responses, and enforces request timeouts.
  - Integrated with CesiumJS `LEFT_CLICK` ellipsoid picking (`onMapClick`) so users can click anywhere on the globe to inspect the resolved street/place name and immediately click **Set Origin** or **Set Destination**.
- **Route Intelligence (`src/lib/geospatial/routing.ts`, `src/lib/geospatial/rust-client.ts`):**
  - `/api/routes` surfaces Rust-computed `intelligence` metadata (`continuity.isContinuous`, `continuity.maxSegmentGapMeters`, `continuity.discontinuityIndices`, `sharpTurnCount`, `originalVertexCount`, `simplifiedVertexCount`) directly to the cockpit UI.

---

## 8. Backend API Hardening & Security Controls

- **SSRF & Cloud Metadata Defense (`src/lib/env.ts`):**
  - `isSafeExternalProviderUrl` rejects cloud metadata hosts (`169.254.169.254`, `metadata.google.internal`, `100.100.100.200`), loopback (`127.0.0.0/8`, `::1`), RFC1918 private networks (`10/8`, `172.16/12`, `192.168/16`), link-local (`169.254/16`, `fe80::/10`), and URLs with embedded credentials (`user:pass@`).
  - `RUST_ENGINE_URL` explicitly blocks cloud metadata hosts while permitting local sidecar addresses (`127.0.0.1` / `localhost`) for co-located deployments.
- **Payload & Input Bounds:**
  - `POST /api/saved-routes`: Maximum `50,000` coordinates per route.
  - `PATCH /api/sessions/[id]`: Rejects empty update bodies with HTTP `400`.
  - `GET /api/sessions/[id]`: Validates UUID format (returning `400` on invalid IDs like `not-a-uuid`) and enables session recovery.
  - Pagination (`limit`, `offset`) added to `GET /api/saved-routes` and `GET /api/sessions`.
- **Security Headers Verified Live:** `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`.

---

## 9. Supabase Schema & Live Additive Migration

- **Migration File:** `supabase/migrations/20261215180000_phase3_camera_and_simulation_modes.sql`
- **Target Project:** `cnjkpeiufjuyxntfahrm` (`ap-southeast-1`, PostgreSQL `17.12.0.002`)
- **Status:** Applied live via Supabase MCP (`{"success": true}`).
- **Changes (100% additive, zero destructive operations):**
  - Widened `CHECK` constraints on `user_preferences.preferred_camera` and `simulation_sessions.camera_mode` to allow `('cockpit', 'chase', 'follow', 'aerial', 'free')`.
  - Added `simulation_mode text not null default 'kinematic' check (simulation_mode in ('kinematic', 'linear'))` to both `user_preferences` and `simulation_sessions`.
  - Updated TypeScript database bindings in `src/lib/supabase/types.ts` to match.

---

## 10. Frontend & Liquid Glass Cockpit Evolution

Delivered in Commit `39cc8d1`:
- **Live Telemetry HUD (`src/components/ExploreWorkspace.tsx`, `src/lib/format.ts`):**
  - Real-time speedometer formatted via `formatSpeed(speedMps, units)` (`km/h` or `mph`).
  - Driving phase badge (`Accelerating`, `Cruising`, `Cornering`, `Braking`, `Stopped`).
  - Live remaining distance and dynamic ETA.
  - Rust route intelligence badges (continuity status and sharp-turn count).
- **Controls & Keyboard Shortcuts:**
  - 5 camera buttons mapped to keys `1` (Cockpit), `2` (Chase), `3` (Follow), `4` (Aerial), `5` (Free Orbit).
  - Key `M` (plus HUD toggle) switches between **Kinematic** and **Linear** driving modes without resetting route progress.
- **Interactive Globe Picking:**
  - Clicking the CesiumJS globe displays a Liquid Glass reverse-geocoded place card with one-click **Set Origin** / **Set Destination** actions.
- **Settings Persistence (`src/app/settings/page.tsx`):**
  - Extended user preference controls to persist default camera mode (all 5 presets) and default simulation mode (`kinematic` / `linear`).

---

## 11. Performance Benchmarks

Measured using Criterion (`cargo bench -- --quick`) on a 10,000-vertex synthetic route (`rustc 1.100.1`):

| Benchmark | Phase 2 Baseline | Phase 3 Measured | 95% Confidence Interval | Notes |
|---|---:|---:|---|---|
| `process_route_10k_vertices_rdp` | `1.4391 ms` | **`2.7826 ms`** | `[2.7671 ms, 2.8447 ms]` | Now includes continuity check, curvature estimation, sharp-turn count, RDP, and bbox. |
| `sample_5k_uniform_from_10k_route` | — | **`243.70 µs`** | `[243.07 µs, 246.19 µs]` | Uniform resampling of 5,000 points from 10k vertices. |
| `sample_adaptive_10k_route` | — | **`92.780 µs`** | `[91.942 µs, 92.989 µs]` | Curvature-aware adaptive resampling. |
| `detect_turns_10k_route` | — | **`34.715 µs`** | `[34.093 µs, 34.870 µs]` | Full turn-angle & severity classification across 10k vertices. |

All route intelligence operations complete in **under 3 milliseconds** for a 10,000-vertex route, well within real-time interactive API budgets.

---

## 12. Automated Test Coverage

All automated checks executed locally on the final code:

- **Rust Workspace (`rustc 1.100.1`):**
  - `cargo fmt --all -- --check`: **PASS**
  - `cargo clippy --workspace --all-targets -- -D warnings`: **PASS**
  - `cargo test --workspace`: **19 / 19 PASS**
    - `nusadrive-engine-api`: 5 integration tests (health, Bearer auth enforcement, analyze, kinematics, bounds validation)
    - `geospatial`: 7 tests (including 3 `proptest` property-based suites)
    - `route-engine`: 4 tests (including 1 `proptest` suite)
    - `simulation-engine`: 3 tests (kinematic solver, corner deceleration, camera presets)
  - `cargo build --release -p nusadrive-engine-api`: **PASS** (`5.51s`)
- **Next.js Application (`Node.js v18.20.4`, `Next.js 15.5.29`, `Vitest 2.1.9`):**
  - `npm run typecheck`: **PASS**
  - `npm run lint`: **PASS** (0 errors, 0 warnings)
  - `npm test`: **30 / 30 PASS across 5 test files** (including 8 new tests in `tests/phase3-kinematics-and-hardening.test.ts`)
  - `npm run build`: **PASS** (18 / 18 static and dynamic routes compiled cleanly)

---

## 13. Live Local E2E Smoke Test Results

Executed against the compiled Rust release binary (`nusadrive-engine-api`) and production Next.js server (`next start`) running locally on `127.0.0.1`:

| # | Check | HTTP Status | Verified Response Details |
|---|---|---:|---|
| 1 | `GET /health` (Rust) | `200` | `{"status":"ok","service":"nusadrive-engine-api","version":"0.1.0","authEnforced":true}` |
| 2 | `POST /v1/routes/analyze` (no token) | `401` | Unauthorized rejected as expected. |
| 3 | `POST /v1/routes/analyze` (90° corner + Bearer) | `200` | `isContinuous: true`, `turnsDetected: 1`, `turnSeverity: "sharp"`. |
| 4 | `POST /v1/simulation/kinematics` (90° corner, 60 samples) | `200` | `totalDistanceMeters: 1108.72`, `totalSimulatedSeconds: 108.14`, `maxSpeedMps: 16.67` (~60 km/h), `averageSpeedMps: 10.25`, mid-corner `speedMps: 7.69` (~27.7 km/h), `curvatureRadPerM: 0.044`, `phase: "cornering"`. |
| 5 | `GET /api/health` (Next.js) | `200` | `rustEngine.reachable: true`, `rustEngine.authEnforced: true`, headers `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`. |
| 6 | `POST /api/routes` (Live OSRM Monas → Bundaran HI via Rust) | `200` | `processingEngine: "rust"`, `distanceMeters: 4012.1`, `intelligence: { continuity: { isContinuous: true, maxSegmentGapMeters: 353.61, discontinuityIndices: [] }, sharpTurnCount: 2, originalVertexCount: 193, simplifiedVertexCount: 193 }`. |
| 7 | `GET /api/places/reverse` | `400` / `200` | Invalid (`lat=999`) -> `400`; valid (`lat=-6.1754&lng=106.8272`) -> `200`, resolved `"Jalan Medan Merdeka Utara"` live from Nominatim. |
| 8 | `GET /api/sessions/not-a-uuid` | `400` | Invalid UUID rejected cleanly before DB query. |

---

## 14. Honest Verification Matrix

| Capability / Surface | Status | Evidence / Notes |
|---|---|---|
| Rust geospatial, route-engine, simulation-engine, Axum API | **Automated-test & Live-test verified** | 19/19 Rust tests, Criterion benchmarks, live release binary smoke tests. |
| Next.js API routes, SSRF guards, reverse geocoding, Rust client | **Automated-test & Live-test verified** | 30/30 Vitest tests, `next build`, live `next start` E2E against OSRM + Nominatim + Rust. |
| Supabase Phase 3 additive migration | **Live-test verified (DB)** | Applied directly to live Supabase project `cnjkpeiufjuyxntfahrm` (`{"success":true}`). |
| CesiumJS 5-mode camera & Liquid Glass HUD logic | **Implemented & Automated-test verified** | TypeScript compilation, ESLint, Vitest unit/controller tests pass. |
| Headless browser WebGL / CesiumJS visual rendering E2E | **Blocked** | Sandbox `/usr/bin/chromium` enforces enterprise URL policy (`ERR_BLOCKED_BY_ADMINISTRATOR` on `localhost`/`127.0.0.1`). |
| Production cloud deployment (Vercel + hosted Rust container) | **Not verified** | `rust-engine/Dockerfile` and Next.js production build are ready, but live cloud deployment was not executed in this session. |

---

## 15. Production Deployment Guide & Required Environment Variables

### Next.js Frontend / API (e.g., Vercel)
Configure the following environment variables (never commit values to Git):
- `NEXT_PUBLIC_SUPABASE_URL` — Supabase project URL.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase public anon key.
- `NEXT_PUBLIC_CESIUM_ION_TOKEN` — *(Optional)* Cesium Ion token for 3D terrain/tiles; graceful fallback if omitted.
- `RUST_ENGINE_URL` — Internal or private HTTPS URL of the deployed Rust sidecar.
- `RUST_ENGINE_TOKEN` — Shared Bearer token matching `NUSADRIVE_ENGINE_TOKEN` on the Rust service.
- `OSRM_BASE_URL` — *(Optional)* Custom public HTTPS OSRM routing endpoint (validated by SSRF guard).
- `NOMINATIM_BASE_URL` — *(Optional)* Custom public HTTPS Nominatim endpoint (validated by SSRF guard).

### Rust Engine Sidecar (`rust-engine/Dockerfile`)
```bash
docker build -t nusadrive-engine-api ./rust-engine
docker run -d -p 8080:8080 \
  -e PORT=8080 \
  -e NUSADRIVE_ENGINE_TOKEN="<strong-random-token>" \
  nusadrive-engine-api
```
Health check endpoint: `GET /health` (returns HTTP `200` with `authEnforced: true`).

---

## 16. Known Limitations & Next-Phase Roadmap

- **Browser WebGL E2E Verification:** Run Playwright against a non-policy-restricted Chromium instance in CI (e.g., GitHub Actions) to visually verify CesiumJS canvas frames, Cockpit terrain clearance, and click-to-reverse-geocode overlays.
- **Distributed Rate Limiting:** In-memory rate limiting works for single-instance Node servers; multi-region serverless deployments should move rate-limit counters to Redis/Upstash.
- **Elevation-Aware Kinematics:** Current kinematic speed profiles account for horizontal curvature; incorporating DEM/Cesium elevation grade ($\sin\theta$) into longitudinal acceleration/braking is a natural Phase 4 enhancement.
- **Traffic & Street-Level Imagery:** Live traffic speed feeds and street-level imagery overlays remain optional future integrations once provider API keys are provisioned.

---

## 17. Complete Phase 3 Commit History

All commits were verified before being pushed directly to `levinn68/nusadrive` (`main`):

1. **`8c3f6b430090b59bd3f610acd1688cf300426a7d` (`8c3f6b4`)** — `feat(rust-engine): add curvature analysis, turn detection, adaptive sampling, kinematic solver, and Dockerfile`
2. **`2fd57b1d3c9411aa4346345f5bab636dfb77b0fc` (`2fd57b1`)** — `feat(backend): add SSRF guards, reverse geocoding API, pagination/recovery, Rust intelligence client, and Phase 3 migration`
3. **`39cc8d1f69fff2cbf131b67f7e2ad3bb087ede52` (`39cc8d1`)** — `feat(simulation-ui): add kinematic driving profile, 5-mode CesiumJS camera rig, speedometer HUD, and Phase 3 Vitest suite`
4. **Commit 4 (this file)** — `docs(phase3): add consolidated NUSADRIVE_PHASE3_REPORT.md`

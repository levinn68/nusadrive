# NUSADRIVE — Next Phase Engineering Report

**Product:** NUSADRIVE — *Real World. Virtual Drive.*  
**Repository:** `https://github.com/levinn68/nusadrive` (`main` branch)  
**Supabase Project:** `cnjkpeiufjuyxntfahrm` (`ap-southeast-1`, Postgres `17.12.0.002`)  
**Report Date:** 2026-12-15

---

## A. Executive Summary & Baseline Audit

NUSADRIVE was audited from baseline commit `89bcf7b0ef3c54cc3ddb5df987d31d21c176a412` across the Next.js 15 App Router frontend, API route layer, geospatial/simulation engines, and live Supabase database (`cnjkpeiufjuyxntfahrm`).

### Key Weaknesses Identified in Baseline
1. **Security & Data Hygiene:**
   - `/api/saved-routes` interpolated user search query text directly into a Supabase `.or(...)` PostgREST filter string, creating a PostgREST filter injection vector.
   - Serialized saved route responses exposed raw `user_id` UUIDs on public routes.
   - `next.config.ts` did not emit standard HTTP security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
   - `src/lib/env.ts` accepted arbitrary provider URLs without validating `http:`/`https:` schemes.
   - `src/lib/geospatial/rate-limit.ts` used an unbounded `Map` that could grow indefinitely under distributed traffic.
2. **Backend Reliability & Observability:**
   - Nominatim geocoding and OSRM routing had no retry handling on transient HTTP `502–504` responses, and geocoding had no short-TTL cache for repeated queries.
   - No `/api/health` endpoint existed to inspect web service, Supabase configuration, and Rust engine connectivity.
3. **Geospatial Compute Bottleneck:**
   - Large road geometries (>1,500–10,000 vertices) lacked native high-throughput validation, geodesic indexing, bounding-box computation, and Ramer-Douglas-Peucker (RDP) level-of-detail simplification.
4. **Frontend & 3D Viewport Ergonomics:**
   - `CesiumViewport.tsx` included `onActiveLayerChange` in the Viewer initialization `useEffect` dependency array, risking unnecessary WebGL context teardown/re-creation if a parent passed a non-memoized callback.
   - Camera tracking snapped back to the vehicle marker whenever `sample.progress > 0`, fighting manual orbit/pan/zoom while paused, and lacked shortest-angle heading damping across 0°/360° turns.
   - `PlaceSearchInput.tsx` lacked ARIA combobox semantics and keyboard navigation (`ArrowDown`/`ArrowUp`/`Enter`/`Escape`).
   - `ExploreWorkspace.tsx` lacked `visibilitychange` frame-delta protection, collapsible map-first sidebar mode, cockpit keyboard shortcuts, and mobile `100dvh`/`overflow-x` safeguards.

---

## B. Live Supabase Audit (`cnjkpeiufjuyxntfahrm`)

Inspected directly against `cnjkpeiufjuyxntfahrm` (`ap-southeast-1`) via SQL (`pg_policies`) and Supabase Advisors (`get_issues`):
- **RLS Coverage:** All 5 tables (`profiles`, `user_preferences`, `saved_routes`, `simulation_sessions`, `recent_searches`) have Row Level Security enabled with `(select auth.uid())` policy optimization.
- **Function Hardening:** `handle_new_user()` is revoked from `public`, `anon`, and `authenticated`.
- **Advisors Status:** **0 security warnings** and **0 performance warnings** (only 8 informational `unused_index` notices on empty pre-traffic tables). No destructive database migrations were required.

---

## C. Modular Rust Geospatial & Simulation Engine (`rust-engine/`)

Introduced a modular Cargo workspace under `rust-engine/` to offload CPU-bound geospatial geometry processing, binary-search route sampling, and camera trajectory smoothing from Node.js, while keeping Next.js as the web/API layer and Supabase as Auth/DB/PostGIS.

### Workspace Structure
- `rust-engine/crates/geospatial` (`nusadrive-geospatial`): WGS84 validation, great-circle Haversine distance, forward azimuth bearing, antimeridian normalization (`[-180, 180]`), GeoJSON coordinate filtering/deduplication, bounding box calculation, and Ramer-Douglas-Peucker simplification (`geo` crate) with `proptest` property tests.
- `rust-engine/crates/route-engine` (`nusadrive-route-engine`): Cumulative geodesic `RouteIndex` with `O(log n)` binary-search distance/progress sampling, uniform trajectory sampling, `process_route_geometry`, `proptest` monotonicity checks, and Criterion benchmarks (`benches/route_bench.rs`).
- `rust-engine/crates/simulation-engine` (`nusadrive-simulation-engine`): `generate_camera_trajectory` with shortest-angle heading damping for `follow`, `chase`, and `aerial` presets.
- `rust-engine/services/api` (`nusadrive-engine-api`): Axum + Tokio HTTP/JSON service with `tracing`, 8 MiB request body limit, 200,000-vertex guard, and constant-time Bearer token middleware (`RUST_ENGINE_TOKEN`).
  - `GET /health` (unauthenticated health + `authEnforced` status)
  - `POST /v1/routes/process` (protected)
  - `POST /v1/routes/sample` (protected)
  - `POST /v1/simulation/trajectory` (protected)

---

## D. Next.js Integration & Graceful Fallback Contract

- Created `src/lib/geospatial/rust-client.ts` (`processRouteWithRust`, `checkRustEngineHealth`) using `RUST_ENGINE_URL` and optional `RUST_ENGINE_TOKEN` with a 2.5s request timeout.
- Updated `src/lib/geospatial/routing.ts` (`OsrmRoutingProvider`) to offload primary route validation and RDP LOD simplification (triggered for routes >1,500 vertices) to the Rust service when configured, returning `processingEngine: "rust" | "typescript-fallback"` and `processingTimeMs`.
- When `RUST_ENGINE_URL` is unset, unreachable, or returns a non-200 status, the platform transparently falls back to TypeScript without interrupting routing or playback.
- Added `GET /api/health` (`src/app/api/health/route.ts`) reporting web service status, Supabase configuration status, and live Rust engine reachability/latency.

---

## E. Security & Reliability Hardening

- **PostgREST Injection Fix:** Extracted `sanitizeSearchFilter` (`src/lib/supabase/sanitize.ts`) stripping non-alphanumeric filter syntax (`[^a-zA-Z0-9\s-]`, capped at 80 chars) before `.or(...)` interpolation in `src/app/api/saved-routes/route.ts`.
- **PII / UUID Minimization:** Removed raw `userId` UUIDs from serialized responses in `/api/saved-routes` and `/api/saved-routes/[id]`, exposing only `isOwner: boolean`.
- **HTTP Security Headers:** Added `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=(self)` in `next.config.ts`.
- **URL Validation:** Added strict `http:`/`https:` scheme validation in `src/lib/env.ts` for `ROUTING_BASE_URL`, `GEOCODING_BASE_URL`, and `RUST_ENGINE_URL`.
- **Bounded Rate Limiter:** Added `MAX_BUCKETS = 1000` stale-entry pruning and FIFO eviction in `src/lib/geospatial/rate-limit.ts`.
- **Provider Caching & Retries:** Added a bounded 60s TTL cache (max 100 entries) and single retry on transient HTTP `502–504` in `src/lib/geospatial/geocoding.ts`, plus transient retry handling in `src/lib/geospatial/routing.ts`.
- **Constant-Time Auth in Rust API:** Implemented constant-time byte comparison for `Authorization: Bearer <token>` on all `/v1/*` endpoints.

---

## F. Frontend, 3D Viewport & Mobile UX Upgrades

- **`src/components/CesiumViewport.tsx`:**
  - Stored `onActiveLayerChange` in a ref so the Cesium `Viewer` initializes strictly once (`[]` dependency array).
  - Added shortest-angle heading damping (`0.22` lerp factor) to prevent 360° camera snaps across north.
  - Gated camera tracking on `isPlaying || didSeek` (via `seekVersion` prop) so users can freely orbit, pan, and zoom the globe while paused.
- **`src/components/PlaceSearchInput.tsx`:**
  - Added `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-activedescendant`, and full keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`).
- **`src/components/ExploreWorkspace.tsx`:**
  - Added `visibilitychange` listener to pause playback and reset frame timestamps when backgrounded, plus `0.25s` delta clamping.
  - Added collapsible sidebar toggle (`sidebarCollapsed`) for full-width 3D map immersion.
  - Added cockpit keyboard shortcuts (`Space` play/pause, `R` restart, `1`/`2`/`3` Follow/Chase/Aerial camera presets).
  - Added 2 one-click real OSRM starter corridors (`Jakarta: Monas → Bundaran HI` and `Bali: Kuta → Uluwatu`) that route live through `/api/routes`.
  - Added an engine provenance badge (`Rust Engine · X.Xms` / `TS Engine`) in the Road Routes panel.
- **`src/app/globals.css`:**
  - Added `overflow-x: hidden`, `100dvh` mobile viewport sizing, `.nd-workspace.sidebar-collapsed`, active search option styling, starter chip styling, and tightened mobile HUD/dock spacing below `720px`.

---

## G. Measured Performance Benchmarks (Rust vs. TypeScript)

Measured on the same Linux VM (`rustc 1.100.1` release profile vs. `Node.js v18.20.4`) using an identical 10,000-vertex synthetic geospatial route and 5,000 uniform geodesic samples:

| Workload | Rust (`nusadrive-route-engine`, Criterion) | TypeScript (`Node.js v18.20.4`, 50 runs) | Measured Speedup |
| --- | --- | --- | --- |
| 10,000-vertex route indexing (+ RDP simplification & bbox in Rust) | **1.4391 ms** (`[1.4373 ms, 1.4396 ms]`) | **2.042 ms** (indexing only, no RDP) | **1.42× faster** (while doing extra RDP + bbox work) |
| 5,000 uniform geodesic samples from 10,000-vertex route | **0.244 ms** (`244.15 µs`, `[241.62 µs, 254.28 µs]`) | **0.535 ms** | **2.19× faster** |
| Live E2E Monas → Bundaran HI (193 OSRM nodes via HTTP) | **0.07 ms** server processing (`2.48 ms` `/health` RTT) | N/A (fallback) | Sub-millisecond geometry processing |

---

## H. Verification & Test Results

All checks below were executed directly against the final code before pushing:

1. **Rust Toolchain Verification (`rust-engine/`):**
   - `cargo fmt --all -- --check`: **PASS**
   - `cargo clippy --workspace --all-targets -- -D warnings`: **PASS** (0 warnings)
   - `cargo test --workspace`: **PASS — 13/13 tests passed** (`3` Axum API integration tests, `5` geospatial unit/proptest tests, `3` route-engine unit/proptest tests, `2` simulation-engine tests)
   - `cargo build --release -p nusadrive-engine-api`: **PASS**
2. **Next.js & TypeScript Verification:**
   - `npm run typecheck` (`tsc --noEmit`): **PASS** (0 errors)
   - `npm run lint` (`eslint .`): **PASS** (0 warnings/errors)
   - `npm test` (`vitest run`): **PASS — 4/4 test files, 22/22 tests passed** (including 7 new security, URL validation, bounded rate-limit, PostgREST sanitization, and Rust fallback tests in `tests/security-and-rust-integration.test.ts`)
   - `npm run build`: **PASS** (17/17 static/dynamic pages and 10 API routes compiled cleanly)
3. **Live Rust + Next.js End-to-End Interop Smoke Test:**
   - Started `nusadrive-engine-api` (release binary) on `127.0.0.1:8091` with `RUST_ENGINE_TOKEN=smoke-test-token` and `next start` on `127.0.0.1:3098`.
   - `GET /api/health` → `200 OK`, `rustEngine: { configured: true, reachable: true, latencyMs: 2.48, version: "0.1.0", authEnforced: true }`.
   - Unauthorized `POST http://127.0.0.1:8091/v1/routes/process` (no Bearer token) → **`HTTP 401`**.
   - Live `POST /api/routes` (Monas → Bundaran HI) → **`200 OK`**, `provider: "OSRM OpenStreetMap Routing"`, `processingEngine: "rust"`, `processingTimeMs: 0.07`, `primaryDistanceMeters: 4012.1`, `primaryDurationSeconds: 301.1`, `primaryNodes: 193`.
   - `GET /` response headers verified: `x-content-type-options: nosniff`, `x-frame-options: SAMEORIGIN`, `referrer-policy: strict-origin-when-cross-origin`, `permissions-policy: camera=(), microphone=(), geolocation=(self)`.

---

## I. Commits Pushed to `main`

| Commit SHA | Milestone |
| --- | --- |
| `b0596fba64fefa3815e1efc2b0a8055f390e8577` | `feat(rust): add modular Rust geospatial, route, and simulation engine service` |
| `92a8fa019502ea303cfbb82a3b881ec7ae2f3e88` | `feat(backend): harden API security, add health endpoint, caching/retries, and Rust engine integration` |
| `668c8bc2bf3ffa09b8bb0477415a2b1038764a7b` | `feat(frontend): fix CesiumJS lifecycle/camera damping, add keyboard UX, mobile polish, and security tests` |
| *(this commit)* | `docs: add consolidated NUSADRIVE_NEXT_PHASE_REPORT.md` |

---

## J. Environment Variables Reference

Documented in `.env.example` (no secrets committed):
- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- `NEXT_PUBLIC_CESIUM_ION_TOKEN` (optional — enables Cesium World Terrain & OSM 3D Buildings)
- `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`, `GOOGLE_MAPS_SERVER_KEY` (optional — enables Photorealistic 3D Tiles & Street View coverage checks)
- `ROUTING_BASE_URL`, `GEOCODING_BASE_URL` (optional — defaults to public OSRM & Nominatim)
- `RUST_ENGINE_URL`, `RUST_ENGINE_TOKEN` (optional — enables the Rust geospatial engine; falls back to TypeScript when unset)

---

## K. Implementation Status Matrix

| Area | Implemented | Unit / Integration Tested | Verified Live Locally | Verified in Production |
| --- | --- | --- | --- | --- |
| Rust Geospatial, Route & Simulation Engine (`rust-engine/`) | Yes | Yes (`cargo test`: 13/13) | Yes (E2E with Next.js) | Not Yet Deployed |
| Next.js Rust Client + Graceful TS Fallback | Yes | Yes (`vitest`: 22/22) | Yes (`processingEngine: "rust"`) | Not Yet Deployed |
| Security Hardening (PostgREST filter, headers, URL check, bounded rate-limit) | Yes | Yes (`vitest`) | Yes (live headers + 401 check) | Not Yet Deployed |
| Supabase RLS & Policies (`cnjkpeiufjuyxntfahrm`) | Yes | Audited via SQL + Advisors | N/A | **Yes (Live DB)** |
| Frontend CesiumJS Lifecycle, Heading Damping, Keyboard & Mobile UX | Yes | Typecheck + Lint + Build | Not browser-rendered in VM* | Not Yet Deployed |

---

## L. Honest Limitations & Next Production Steps

1. **Headless Browser E2E Limitation in Sandbox VM:** `/usr/bin/chromium` in this sandbox enforces an enterprise URL policy (`ERR_BLOCKED_BY_ADMINISTRATOR` on `localhost`/`127.0.0.1`), so automated headless WebGL rendering and visual screenshot E2E checks could not be executed inside this VM. Visual/WebGL verification should be run in a standard desktop/mobile browser after deployment.
2. **Production Deployment:** Deploy the Next.js app (e.g., Vercel) and host `nusadrive-engine-api` as a sidecar or private container service (Fly.io, Railway, or VPS) with `RUST_ENGINE_URL` and a strong `RUST_ENGINE_TOKEN` configured in environment secrets.
3. **Node.js Runtime Version:** Upgrade the production runtime to Node.js 22 LTS (per `@supabase/supabase-js` deprecation notice on Node 18/20).

# Technical Architecture

## Stack
TypeScript, Next.js App Router, React, CesiumJS, Google Photorealistic 3D Tiles candidate, OpenStreetMap, OSRM prototype routing, Node.js API, PostgreSQL/PostGIS for persistence, Tailwind CSS planned.

CesiumJS is the geographic renderer, not a complete driving-game engine. ROADSIM implements route playback, sampling, camera rig, progress, and mode switching.

## Data flow
Place search -> geocoder -> coordinates -> routing provider -> normalized route -> route overlay -> cumulative distance sampler -> camera position/heading -> progress UI.

## Modules
RoutePlanner, MapViewport, RouteLayer, SimulationController, CameraRig, ImageryCoverageService, RoutingService.

## Security
Never commit API keys. Restrict browser keys by domain and API. Keep server secrets on backend. Configure quota, billing alerts, and usage telemetry.

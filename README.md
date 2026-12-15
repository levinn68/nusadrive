# ROADSIM

**Real World. Virtual Drive.**

ROADSIM is a real-world route exploration and virtual driving simulator for the web. Users choose real places, view routes on a geographic 3D map, and play a camera simulation along mapped roads.

> ROADSIM is a route preview and exploration product, not live navigation. 3D tiles and street-level imagery are captured datasets; coverage and capture dates vary. When street-level imagery is unavailable, ROADSIM must clearly fall back to a 3D geographic fly-through rather than invent street details.

## Planned stack
- TypeScript, Next.js App Router, React
- CesiumJS for geographic 3D rendering
- Google Photorealistic 3D Tiles as a candidate imagery provider (coverage, terms, billing, attribution must be verified)
- OpenStreetMap road data with OSRM prototype routing or a production routing provider
- Node.js API and PostgreSQL/PostGIS when persistence is needed

## Repository status
Initial scaffold and product specification. Live imagery, routing, and simulation integrations are not yet configured.

## Getting started
```bash
npm install
cp .env.example .env.local
npm run dev
```
See `docs/` for the product and technical specifications.

## License
No license has been selected yet. Until a license is added, standard copyright applies.

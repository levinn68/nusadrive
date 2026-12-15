# ROADSIM

**Real World. Virtual Drive.**

ROADSIM is a real-world route exploration and virtual driving simulator for the web. The interface now follows an Apple-inspired iOS visual language: translucent Liquid Glass surfaces, SF system typography, rounded controls, layered materials, and compact navigation.

## Product direction
- iOS-inspired Liquid Glass interface adapted for desktop and mobile web.
- Dark map-first navigation cockpit.
- Origin/destination planning, route options, maneuver list, and playback controls.
- CesiumJS geographic 3D rendering planned.
- Street-level captured imagery only where coverage exists.

## Planned stack
- TypeScript, Next.js App Router, React
- CesiumJS for geographic 3D rendering
- Google Photorealistic 3D Tiles as a candidate imagery provider (coverage, terms, billing, attribution must be verified)
- OpenStreetMap road data with OSRM prototype routing or a production routing provider
- Node.js API and PostgreSQL/PostGIS when persistence is needed

## Repository status
The current interface is a visual demo. Live imagery, geocoding, routing, and simulation integrations are not yet configured.

## Getting started
```bash
npm install
cp .env.example .env.local
npm run dev
```
See `docs/` for the product and technical specifications.

## License
No license has been selected yet. Until a license is added, standard copyright applies.

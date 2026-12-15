# Proposed API Contracts

`GET /api/places/search?q=` returns normalized place suggestions with id, name, formatted address, longitude, latitude.

`POST /api/routes` accepts origin/destination coordinates, travel profile and alternatives; returns route id, distance meters, duration seconds, GeoJSON LineString, normalized steps and attribution.

`POST /api/imagery/coverage` returns photorealistic 3D and street-level availability, recommended mode and covered segment ratio when available.

Coordinates use [longitude, latitude]. Distances are meters, durations seconds, progress 0..1.

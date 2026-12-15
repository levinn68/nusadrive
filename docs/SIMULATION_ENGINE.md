# Simulation Engine

## Modes
- Photorealistic 3D fly-through: camera follows real route geometry in supported 3D tiles.
- Street-level panorama journey: actual captured panoramas in route order where supported.
- Driver camera: later lower camera in scene geometry where viable.

## Playback
Use cumulative segment distance, not raw point index. Derive target distance from elapsed time and playback rate, find segment, interpolate geographic position, calculate heading, smooth camera, update progress and maneuver.

## Camera presets
Follow, chase, aerial.

## Reality requirements
3D aerial mesh does not guarantee a driver-eye view. Street imagery has gaps and capture dates. Label active mode. Never fabricate missing road signs, storefronts, lane markings, or traffic as captured reality.

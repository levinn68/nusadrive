use geo::{Coord, LineString, Simplify};
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Mean Earth radius in meters (WGS84 / IUGG).
pub const EARTH_RADIUS_METERS: f64 = 6_371_008.8;

#[derive(Debug, Error)]
pub enum GeospatialError {
    #[error("route geometry must contain at least 2 valid WGS84 coordinates")]
    InsufficientCoordinates,
    #[error("invalid coordinate: lat={lat}, lng={lng}")]
    InvalidCoordinate { lat: f64, lng: f64 },
    #[error("invalid GeoJSON geometry: {0}")]
    InvalidGeoJson(String),
}

/// WGS84 geographic coordinate with explicit latitude and longitude in decimal degrees.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct GeoPoint {
    pub lat: f64,
    pub lng: f64,
}

/// Axis-aligned WGS84 bounding box [south, west, north, east].
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct BoundingBox {
    pub south: f64,
    pub west: f64,
    pub north: f64,
    pub east: f64,
}

impl GeoPoint {
    pub fn new(lat: f64, lng: f64) -> Result<Self, GeospatialError> {
        if !is_valid_wgs84(lat, lng) {
            return Err(GeospatialError::InvalidCoordinate { lat, lng });
        }
        Ok(Self { lat, lng })
    }
}

/// Returns true if (lat, lng) is finite and within valid WGS84 bounds.
#[inline]
pub fn is_valid_wgs84(lat: f64, lng: f64) -> bool {
    lat.is_finite()
        && lng.is_finite()
        && (-90.0..=90.0).contains(&lat)
        && (-180.0..=180.0).contains(&lng)
}

/// Normalizes a longitude difference into [-180.0, 180.0] for shortest-path antimeridian crossings.
#[inline]
pub fn normalize_delta_lng(mut delta: f64) -> f64 {
    while delta > 180.0 {
        delta -= 360.0;
    }
    while delta < -180.0 {
        delta += 360.0;
    }
    delta
}

/// Normalizes a longitude into [-180.0, 180.0].
#[inline]
pub fn normalize_lng(lng: f64) -> f64 {
    let mut res = ((lng + 180.0).rem_euclid(360.0)) - 180.0;
    if (res + 180.0).abs() < f64::EPSILON && lng > 0.0 {
        res = 180.0;
    }
    res
}

/// Computes great-circle Haversine distance in meters between two WGS84 points.
#[inline]
pub fn haversine_distance_meters(a: GeoPoint, b: GeoPoint) -> f64 {
    let lat1 = a.lat.to_radians();
    let lat2 = b.lat.to_radians();
    let d_lat = (b.lat - a.lat).to_radians();
    let d_lng = normalize_delta_lng(b.lng - a.lng).to_radians();

    let sin_lat = (d_lat * 0.5).sin();
    let sin_lng = (d_lng * 0.5).sin();
    let h = (sin_lat * sin_lat + lat1.cos() * lat2.cos() * sin_lng * sin_lng).clamp(0.0, 1.0);
    2.0 * EARTH_RADIUS_METERS * h.sqrt().asin()
}

/// Computes forward azimuth (bearing) in degrees [0, 360) from point `a` to point `b`.
#[inline]
pub fn forward_bearing_degrees(a: GeoPoint, b: GeoPoint) -> f64 {
    let lat1 = a.lat.to_radians();
    let lat2 = b.lat.to_radians();
    let d_lng = normalize_delta_lng(b.lng - a.lng).to_radians();

    let y = d_lng.sin() * lat2.cos();
    let x = lat1.cos() * lat2.sin() - lat1.sin() * lat2.cos() * d_lng.cos();
    if x.abs() < 1e-12 && y.abs() < 1e-12 {
        return 0.0;
    }
    y.atan2(x).to_degrees().rem_euclid(360.0)
}

/// Validates and filters GeoJSON `[lng, lat]` pairs into deduplicated `GeoPoint`s.
pub fn parse_geojson_coords(coords: &[[f64; 2]]) -> Vec<GeoPoint> {
    let mut out = Vec::with_capacity(coords.len());
    for &[lng, lat] in coords {
        if !is_valid_wgs84(lat, lng) {
            continue;
        }
        let candidate = GeoPoint { lat, lng };
        if let Some(&prev) = out.last() {
            if haversine_distance_meters(prev, candidate) <= 0.01 {
                continue;
            }
        }
        out.push(candidate);
    }
    out
}

/// Computes the bounding box of a non-empty slice of WGS84 points.
pub fn compute_bounding_box(points: &[GeoPoint]) -> Option<BoundingBox> {
    let first = points.first()?;
    let mut south = first.lat;
    let mut north = first.lat;
    let mut west = first.lng;
    let mut east = first.lng;

    for pt in &points[1..] {
        if pt.lat < south {
            south = pt.lat;
        }
        if pt.lat > north {
            north = pt.lat;
        }
        if pt.lng < west {
            west = pt.lng;
        }
        if pt.lng > east {
            east = pt.lng;
        }
    }

    Some(BoundingBox {
        south,
        west,
        north,
        east,
    })
}

/// Simplifies a route polyline using Ramer-Douglas-Peucker with epsilon in degrees
/// (e.g., `0.00005` ≈ 5.5m at the equator) while preserving start and end vertices.
pub fn simplify_route_rdp(points: &[GeoPoint], epsilon_degrees: f64) -> Vec<GeoPoint> {
    if points.len() <= 2 || !epsilon_degrees.is_finite() || epsilon_degrees <= 0.0 {
        return points.to_vec();
    }

    let line = LineString::new(
        points
            .iter()
            .map(|p| Coord { x: p.lng, y: p.lat })
            .collect(),
    );
    let simplified = line.simplify(&epsilon_degrees);
    simplified
        .0
        .into_iter()
        .map(|c| GeoPoint { lat: c.y, lng: c.x })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn haversine_jakarta_landmarks() {
        let monas = GeoPoint {
            lat: -6.1754,
            lng: 106.8272,
        };
        let bundaran_hi = GeoPoint {
            lat: -6.1950,
            lng: 106.8230,
        };
        let d = haversine_distance_meters(monas, bundaran_hi);
        assert!(d > 2150.0 && d < 2300.0, "unexpected distance: {d}");
    }

    #[test]
    fn cardinal_bearings() {
        let origin = GeoPoint { lat: 0.0, lng: 0.0 };
        assert!(
            (forward_bearing_degrees(origin, GeoPoint { lat: 1.0, lng: 0.0 }) - 0.0).abs() < 0.1
        );
        assert!(
            (forward_bearing_degrees(origin, GeoPoint { lat: 0.0, lng: 1.0 }) - 90.0).abs() < 0.1
        );
        assert!(
            (forward_bearing_degrees(GeoPoint { lat: 1.0, lng: 0.0 }, origin) - 180.0).abs() < 0.1
        );
        assert!(
            (forward_bearing_degrees(GeoPoint { lat: 0.0, lng: 1.0 }, origin) - 270.0).abs() < 0.1
        );
    }

    #[test]
    fn rdp_simplification_preserves_endpoints() {
        let pts: Vec<GeoPoint> = (0..100)
            .map(|i| GeoPoint {
                lat: -6.175 + (i as f64) * 0.0001,
                lng: 106.827 + (i as f64) * 0.0001,
            })
            .collect();
        let simplified = simplify_route_rdp(&pts, 0.00005);
        assert_eq!(simplified.len(), 2);
        assert_eq!(simplified.first(), pts.first());
        assert_eq!(simplified.last(), pts.last());
    }

    proptest! {
        #[test]
        fn distance_is_symmetric_and_non_negative(
            lat1 in -89.9f64..89.9,
            lng1 in -179.9f64..179.9,
            lat2 in -89.9f64..89.9,
            lng2 in -179.9f64..179.9,
        ) {
            let a = GeoPoint { lat: lat1, lng: lng1 };
            let b = GeoPoint { lat: lat2, lng: lng2 };
            let d1 = haversine_distance_meters(a, b);
            let d2 = haversine_distance_meters(b, a);
            prop_assert!(d1 >= 0.0);
            prop_assert!((d1 - d2).abs() < 1e-6);
        }

        #[test]
        fn bearing_is_always_in_range(
            lat1 in -89.0f64..89.0,
            lng1 in -179.0f64..179.0,
            lat2 in -89.0f64..89.0,
            lng2 in -179.0f64..179.0,
        ) {
            let a = GeoPoint { lat: lat1, lng: lng1 };
            let b = GeoPoint { lat: lat2, lng: lng2 };
            let bearing = forward_bearing_degrees(a, b);
            prop_assert!((0.0..360.0).contains(&bearing));
        }
    }
}

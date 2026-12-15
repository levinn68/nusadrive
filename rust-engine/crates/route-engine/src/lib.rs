use nusadrive_geospatial::{
    compute_bounding_box, estimate_vertex_curvatures, evaluate_continuity, forward_bearing_degrees,
    haversine_distance_meters, normalize_delta_lng, normalize_lng, parse_geojson_coords,
    signed_turn_angle_degrees, simplify_route_rdp, BoundingBox, GeoPoint, GeospatialError,
    RouteContinuityReport,
};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteSample {
    pub position: GeoPoint,
    pub heading_degrees: f64,
    pub distance_meters: f64,
    pub total_distance_meters: f64,
    pub progress: f64,
    pub segment_index: usize,
    pub curvature_rad_per_m: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TurnSeverity {
    Slight,
    Moderate,
    Sharp,
    Hairpin,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedTurn {
    pub vertex_index: usize,
    pub distance_meters: f64,
    pub position: GeoPoint,
    pub turn_angle_degrees: f64,
    pub severity: TurnSeverity,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessedRouteSummary {
    pub original_vertex_count: usize,
    pub valid_vertex_count: usize,
    pub simplified_vertex_count: usize,
    pub total_distance_meters: f64,
    pub bounding_box: BoundingBox,
    pub continuity: RouteContinuityReport,
    pub sharp_turn_count: usize,
    pub simplified_coordinates: Vec<[f64; 2]>,
}

/// High-performance cumulative geodesic route sampler backed by binary search,
/// vertex curvature estimation, turn detection, and adaptive sampling.
#[derive(Debug, Clone)]
pub struct RouteIndex {
    points: Vec<GeoPoint>,
    cumulative_meters: Vec<f64>,
    segment_bearings: Vec<f64>,
    vertex_curvatures: Vec<f64>,
    total_distance_meters: f64,
}

impl RouteIndex {
    pub fn from_geojson_coords(coords: &[[f64; 2]]) -> Result<Self, GeospatialError> {
        let points = parse_geojson_coords(coords);
        Self::from_points(points)
    }

    pub fn from_points(points: Vec<GeoPoint>) -> Result<Self, GeospatialError> {
        if points.len() < 2 {
            return Err(GeospatialError::InsufficientCoordinates);
        }

        let mut cumulative_meters = Vec::with_capacity(points.len());
        let mut segment_bearings = Vec::with_capacity(points.len() - 1);
        cumulative_meters.push(0.0);

        let mut total = 0.0;
        for pair in points.windows(2) {
            let seg_dist = haversine_distance_meters(pair[0], pair[1]);
            total += seg_dist;
            cumulative_meters.push(total);
            segment_bearings.push(forward_bearing_degrees(pair[0], pair[1]));
        }

        let vertex_curvatures = estimate_vertex_curvatures(&points);

        Ok(Self {
            points,
            cumulative_meters,
            segment_bearings,
            vertex_curvatures,
            total_distance_meters: total,
        })
    }

    #[inline]
    pub fn total_distance_meters(&self) -> f64 {
        self.total_distance_meters
    }

    #[inline]
    pub fn vertex_count(&self) -> usize {
        self.points.len()
    }

    #[inline]
    pub fn points(&self) -> &[GeoPoint] {
        &self.points
    }

    #[inline]
    pub fn cumulative_meters(&self) -> &[f64] {
        &self.cumulative_meters
    }

    #[inline]
    pub fn vertex_curvatures(&self) -> &[f64] {
        &self.vertex_curvatures
    }

    pub fn check_continuity(&self, max_gap_meters: f64) -> RouteContinuityReport {
        evaluate_continuity(&self.points, max_gap_meters)
    }

    /// Detects significant turns along the route polyline where `|turn_angle| >= min_angle_degrees`.
    pub fn detect_turns(&self, min_angle_degrees: f64) -> Vec<DetectedTurn> {
        let threshold = min_angle_degrees.abs().max(5.0);
        let mut turns = Vec::new();
        if self.segment_bearings.len() < 2 {
            return turns;
        }

        for i in 1..self.segment_bearings.len() {
            let angle =
                signed_turn_angle_degrees(self.segment_bearings[i - 1], self.segment_bearings[i]);
            let abs_angle = angle.abs();
            if abs_angle < threshold {
                continue;
            }
            let severity = if abs_angle >= 120.0 {
                TurnSeverity::Hairpin
            } else if abs_angle >= 65.0 {
                TurnSeverity::Sharp
            } else if abs_angle >= 30.0 {
                TurnSeverity::Moderate
            } else {
                TurnSeverity::Slight
            };
            turns.push(DetectedTurn {
                vertex_index: i,
                distance_meters: self.cumulative_meters[i],
                position: self.points[i],
                turn_angle_degrees: (angle * 100.0).round() / 100.0,
                severity,
            });
        }

        turns
    }

    pub fn sample_at_progress(&self, raw_progress: f64) -> RouteSample {
        let clamped = if raw_progress.is_finite() {
            raw_progress.clamp(0.0, 1.0)
        } else {
            0.0
        };
        self.sample_at_distance(clamped * self.total_distance_meters)
    }

    pub fn sample_at_distance(&self, raw_distance: f64) -> RouteSample {
        if self.total_distance_meters <= 0.0 {
            return RouteSample {
                position: self.points[0],
                heading_degrees: 0.0,
                distance_meters: 0.0,
                total_distance_meters: 0.0,
                progress: 0.0,
                segment_index: 0,
                curvature_rad_per_m: 0.0,
            };
        }

        let distance = if raw_distance.is_finite() {
            raw_distance.clamp(0.0, self.total_distance_meters)
        } else {
            0.0
        };

        let seg_idx = match self
            .cumulative_meters
            .binary_search_by(|d| d.total_cmp(&distance))
        {
            Ok(i) => i.min(self.points.len() - 2),
            Err(i) => i.saturating_sub(1).min(self.points.len() - 2),
        };

        let start = self.points[seg_idx];
        let end = self.points[seg_idx + 1];
        let start_dist = self.cumulative_meters[seg_idx];
        let seg_len = self.cumulative_meters[seg_idx + 1] - start_dist;
        let t = if seg_len > 0.0 {
            ((distance - start_dist) / seg_len).clamp(0.0, 1.0)
        } else {
            0.0
        };

        let delta_lng = normalize_delta_lng(end.lng - start.lng);
        let lat = start.lat + (end.lat - start.lat) * t;
        let lng = normalize_lng(start.lng + delta_lng * t);
        let curvature =
            self.vertex_curvatures[seg_idx] * (1.0 - t) + self.vertex_curvatures[seg_idx + 1] * t;

        RouteSample {
            position: GeoPoint { lat, lng },
            heading_degrees: self.segment_bearings[seg_idx],
            distance_meters: distance,
            total_distance_meters: self.total_distance_meters,
            progress: distance / self.total_distance_meters,
            segment_index: seg_idx,
            curvature_rad_per_m: curvature,
        }
    }

    /// Generates `sample_count` uniformly spaced geodesic samples along the route.
    pub fn sample_uniform(&self, sample_count: usize) -> Vec<RouteSample> {
        let count = sample_count.max(2);
        let denom = (count - 1) as f64;
        (0..count)
            .map(|i| self.sample_at_progress(i as f64 / denom))
            .collect()
    }

    /// Generates curvature-adaptive samples: tighter spacing on curves and turns,
    /// wider spacing on straight road segments.
    pub fn sample_adaptive(&self, max_step_meters: f64, min_step_meters: f64) -> Vec<RouteSample> {
        let max_step = max_step_meters.clamp(5.0, 500.0);
        let min_step = min_step_meters.clamp(2.0, max_step);
        if self.total_distance_meters <= 0.0 {
            return vec![self.sample_at_distance(0.0)];
        }

        let mut samples = Vec::new();
        let mut d = 0.0;
        let max_samples = 20_000usize;

        while d < self.total_distance_meters && samples.len() < max_samples - 1 {
            let sample = self.sample_at_distance(d);
            // Higher curvature tightens step size smoothly toward min_step
            let curvature_factor = (sample.curvature_rad_per_m * 180.0).clamp(0.0, 1.0);
            let step = max_step - (max_step - min_step) * curvature_factor;
            samples.push(sample);
            d += step;
        }
        samples.push(self.sample_at_distance(self.total_distance_meters));
        samples
    }
}

/// Validates, indexes, checks continuity, counts sharp turns, computes bounding box,
/// and optionally simplifies a GeoJSON LineString.
pub fn process_route_geometry(
    coords: &[[f64; 2]],
    simplify_epsilon_degrees: Option<f64>,
) -> Result<ProcessedRouteSummary, GeospatialError> {
    let index = RouteIndex::from_geojson_coords(coords)?;
    let bbox =
        compute_bounding_box(index.points()).ok_or(GeospatialError::InsufficientCoordinates)?;
    let continuity = index.check_continuity(2_500.0);
    let sharp_turn_count = index
        .detect_turns(45.0)
        .iter()
        .filter(|t| matches!(t.severity, TurnSeverity::Sharp | TurnSeverity::Hairpin))
        .count();

    let simplified_points = match simplify_epsilon_degrees {
        Some(eps) if eps > 0.0 => simplify_route_rdp(index.points(), eps),
        _ => index.points().to_vec(),
    };

    let simplified_coordinates = simplified_points
        .iter()
        .map(|p| [p.lng, p.lat])
        .collect::<Vec<_>>();

    Ok(ProcessedRouteSummary {
        original_vertex_count: coords.len(),
        valid_vertex_count: index.vertex_count(),
        simplified_vertex_count: simplified_coordinates.len(),
        total_distance_meters: index.total_distance_meters(),
        bounding_box: bbox,
        continuity,
        sharp_turn_count,
        simplified_coordinates,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    #[test]
    fn uniform_sampling_covers_start_mid_end() {
        let coords = vec![[106.80, -6.17], [106.82, -6.17], [106.84, -6.17]];
        let idx = RouteIndex::from_geojson_coords(&coords).unwrap();
        let samples = idx.sample_uniform(5);
        assert_eq!(samples.len(), 5);
        assert!((samples[0].progress - 0.0).abs() < 1e-9);
        assert!((samples[2].progress - 0.5).abs() < 1e-9);
        assert!((samples[4].progress - 1.0).abs() < 1e-9);
        assert!((samples[2].position.lng - 106.82).abs() < 1e-4);
    }

    #[test]
    fn dateline_crossing_sampling() {
        let coords = vec![[179.5, 0.0], [-179.5, 0.0]];
        let idx = RouteIndex::from_geojson_coords(&coords).unwrap();
        let mid = idx.sample_at_progress(0.5);
        assert!((mid.position.lng.abs() - 180.0).abs() < 1e-3);
    }

    #[test]
    fn detects_turns_and_adaptive_sampling_covers_endpoints() {
        let coords = vec![
            [106.800, -6.170],
            [106.800, -6.175],
            [106.805, -6.175],
            [106.805, -6.170],
        ];
        let idx = RouteIndex::from_geojson_coords(&coords).unwrap();
        let turns = idx.detect_turns(30.0);
        assert_eq!(turns.len(), 2);
        assert!(turns
            .iter()
            .all(|t| matches!(t.severity, TurnSeverity::Sharp)));

        let adaptive = idx.sample_adaptive(80.0, 15.0);
        assert!(adaptive.len() > 10);
        assert!((adaptive.first().unwrap().progress - 0.0).abs() < 1e-9);
        assert!((adaptive.last().unwrap().progress - 1.0).abs() < 1e-9);
    }

    proptest! {
        #[test]
        fn sampling_progress_is_monotonic(p1 in 0.0f64..1.0, p2 in 0.0f64..1.0) {
            let coords = vec![[106.80, -6.17], [106.82, -6.18], [106.85, -6.20]];
            let idx = RouteIndex::from_geojson_coords(&coords).unwrap();
            let (lo, hi) = if p1 <= p2 { (p1, p2) } else { (p2, p1) };
            let s_lo = idx.sample_at_progress(lo);
            let s_hi = idx.sample_at_progress(hi);
            prop_assert!(s_lo.distance_meters <= s_hi.distance_meters + 1e-9);
        }
    }
}

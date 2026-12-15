use nusadrive_geospatial::GeoPoint;
use nusadrive_route_engine::{RouteIndex, RouteSample};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CameraPreset {
    Follow,
    Chase,
    Aerial,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CameraPose {
    pub target: GeoPoint,
    pub smoothed_heading_degrees: f64,
    pub pitch_degrees: f64,
    pub range_meters: f64,
    pub progress: f64,
    pub distance_meters: f64,
}

/// Computes shortest signed angular delta in degrees within (-180, 180].
#[inline]
pub fn shortest_angle_delta_degrees(from_deg: f64, to_deg: f64) -> f64 {
    let mut delta = (to_deg - from_deg).rem_euclid(360.0);
    if delta > 180.0 {
        delta -= 360.0;
    }
    delta
}

/// Generates a smoothly damped sequence of camera poses along a route for a given preset.
pub fn generate_camera_trajectory(
    index: &RouteIndex,
    sample_count: usize,
    preset: CameraPreset,
    smoothing_alpha: f64,
) -> Vec<CameraPose> {
    let samples: Vec<RouteSample> = index.sample_uniform(sample_count.clamp(2, 20_000));
    let alpha = smoothing_alpha.clamp(0.05, 1.0);
    let (pitch_degrees, range_meters) = match preset {
        CameraPreset::Follow => (-22.0, 140.0),
        CameraPreset::Chase => (-14.0, 68.0),
        CameraPreset::Aerial => (-60.0, 720.0),
    };

    let mut poses = Vec::with_capacity(samples.len());
    let mut current_heading = samples.first().map(|s| s.heading_degrees).unwrap_or(0.0);

    for (i, sample) in samples.into_iter().enumerate() {
        if i > 0 {
            let delta = shortest_angle_delta_degrees(current_heading, sample.heading_degrees);
            current_heading = (current_heading + delta * alpha).rem_euclid(360.0);
        }
        poses.push(CameraPose {
            target: sample.position,
            smoothed_heading_degrees: current_heading,
            pitch_degrees,
            range_meters,
            progress: sample.progress,
            distance_meters: sample.distance_meters,
        });
    }

    poses
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shortest_angle_wraps_cleanly_across_north() {
        assert!((shortest_angle_delta_degrees(355.0, 5.0) - 10.0).abs() < 1e-9);
        assert!((shortest_angle_delta_degrees(5.0, 355.0) + 10.0).abs() < 1e-9);
    }

    #[test]
    fn trajectory_generation_produces_valid_camera_poses() {
        let coords = vec![[106.80, -6.17], [106.81, -6.18], [106.83, -6.18]];
        let idx = RouteIndex::from_geojson_coords(&coords).unwrap();
        let poses = generate_camera_trajectory(&idx, 20, CameraPreset::Chase, 0.25);
        assert_eq!(poses.len(), 20);
        assert_eq!(poses[0].pitch_degrees, -14.0);
        assert_eq!(poses[0].range_meters, 68.0);
        assert!(poses
            .iter()
            .all(|p| (0.0..360.0).contains(&p.smoothed_heading_degrees)));
    }
}

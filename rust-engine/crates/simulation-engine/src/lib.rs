use nusadrive_geospatial::GeoPoint;
use nusadrive_route_engine::{RouteIndex, RouteSample};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CameraPreset {
    Cockpit,
    Chase,
    Follow,
    Aerial,
    Free,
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum KinematicPhase {
    Accelerating,
    Cruising,
    Cornering,
    Braking,
    Stopped,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KinematicConfig {
    /// Cruise speed ceiling in m/s (e.g., 16.67 m/s ≈ 60 km/h for urban car).
    pub max_speed_mps: f64,
    /// Comfortable longitudinal acceleration in m/s² (e.g., 2.2 m/s²).
    pub max_accel_mps2: f64,
    /// Comfortable braking deceleration in m/s² (e.g., 3.2 m/s²).
    pub max_decel_mps2: f64,
    /// Lateral acceleration budget in m/s² for cornering speed limits (e.g., 2.6 m/s²).
    pub max_lateral_accel_mps2: f64,
    /// Number of spatial steps along the route for forward/backward speed profiling.
    pub profile_samples: usize,
}

impl Default for KinematicConfig {
    fn default() -> Self {
        Self {
            max_speed_mps: 16.67,
            max_accel_mps2: 2.2,
            max_decel_mps2: 3.2,
            max_lateral_accel_mps2: 2.6,
            profile_samples: 240,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KinematicSample {
    pub time_seconds: f64,
    pub position: GeoPoint,
    pub heading_degrees: f64,
    pub speed_mps: f64,
    pub acceleration_mps2: f64,
    pub distance_meters: f64,
    pub remaining_distance_meters: f64,
    pub progress: f64,
    pub curvature_rad_per_m: f64,
    pub phase: KinematicPhase,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KinematicProfileResult {
    pub samples: Vec<KinematicSample>,
    pub total_simulated_seconds: f64,
    pub total_distance_meters: f64,
    pub max_speed_mps: f64,
    pub average_speed_mps: f64,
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
        CameraPreset::Cockpit => (-7.5, 22.0),
        CameraPreset::Chase => (-14.0, 68.0),
        CameraPreset::Follow => (-22.0, 140.0),
        CameraPreset::Aerial => (-60.0, 720.0),
        CameraPreset::Free => (-35.0, 220.0),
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

/// Computes a practical two-pass (forward acceleration + backward braking) kinematic
/// velocity profile constrained by road curvature, acceleration, and stopping at destination.
pub fn simulate_kinematic_drive(
    index: &RouteIndex,
    config: &KinematicConfig,
) -> KinematicProfileResult {
    let total_dist = index.total_distance_meters();
    let max_speed = config.max_speed_mps.clamp(1.0, 45.0);
    let max_accel = config.max_accel_mps2.clamp(0.3, 6.0);
    let max_decel = config.max_decel_mps2.clamp(0.5, 8.0);
    let max_lat = config.max_lateral_accel_mps2.clamp(0.5, 6.0);
    let n = config.profile_samples.clamp(4, 5_000);

    let spatial = index.sample_uniform(n);
    let ds = if n > 1 {
        total_dist / (n - 1) as f64
    } else {
        0.0
    };

    // Pass 0: curvature-constrained speed ceiling at each spatial sample
    let mut speeds = vec![max_speed; n];
    for (i, s) in spatial.iter().enumerate() {
        let k = s.curvature_rad_per_m.abs();
        if k > 1e-5 {
            let corner_v = (max_lat / k).sqrt().clamp(3.0, max_speed);
            speeds[i] = speeds[i].min(corner_v);
        }
    }
    speeds[0] = 0.0;
    speeds[n - 1] = 0.0;

    // Pass 1 (Forward): enforce acceleration ceiling v_{i+1}^2 <= v_i^2 + 2*a*ds
    for i in 1..n {
        let reachable = (speeds[i - 1] * speeds[i - 1] + 2.0 * max_accel * ds).sqrt();
        speeds[i] = speeds[i].min(reachable);
    }

    // Pass 2 (Backward): enforce braking ceiling v_i^2 <= v_{i+1}^2 + 2*d*ds
    for i in (0..(n - 1)).rev() {
        let reachable = (speeds[i + 1] * speeds[i + 1] + 2.0 * max_decel * ds).sqrt();
        speeds[i] = speeds[i].min(reachable);
    }

    // Integrate elapsed time and classify driving phases
    let mut samples = Vec::with_capacity(n);
    let mut elapsed = 0.0_f64;
    let mut peak_speed = 0.0_f64;

    for i in 0..n {
        let v = speeds[i];
        if v > peak_speed {
            peak_speed = v;
        }
        let mut accel = 0.0;
        if i > 0 {
            let v_prev = speeds[i - 1];
            let v_avg = (0.5 * (v_prev + v)).max(0.5);
            let dt = ds / v_avg;
            elapsed += dt;
            accel = (v - v_prev) / dt.max(1e-3);
        }

        let phase = if v < 0.25 {
            KinematicPhase::Stopped
        } else if accel < -0.35 {
            KinematicPhase::Braking
        } else if accel > 0.35 {
            KinematicPhase::Accelerating
        } else if spatial[i].curvature_rad_per_m > 0.004 {
            KinematicPhase::Cornering
        } else {
            KinematicPhase::Cruising
        };

        samples.push(KinematicSample {
            time_seconds: (elapsed * 100.0).round() / 100.0,
            position: spatial[i].position,
            heading_degrees: spatial[i].heading_degrees,
            speed_mps: (v * 100.0).round() / 100.0,
            acceleration_mps2: (accel * 100.0).round() / 100.0,
            distance_meters: spatial[i].distance_meters,
            remaining_distance_meters: (total_dist - spatial[i].distance_meters).max(0.0),
            progress: spatial[i].progress,
            curvature_rad_per_m: spatial[i].curvature_rad_per_m,
            phase,
        });
    }

    let avg_speed = if elapsed > 0.0 {
        total_dist / elapsed
    } else {
        0.0
    };

    KinematicProfileResult {
        samples,
        total_simulated_seconds: (elapsed * 100.0).round() / 100.0,
        total_distance_meters: total_dist,
        max_speed_mps: (peak_speed * 100.0).round() / 100.0,
        average_speed_mps: (avg_speed * 100.0).round() / 100.0,
    }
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
        let poses = generate_camera_trajectory(&idx, 20, CameraPreset::Cockpit, 0.25);
        assert_eq!(poses.len(), 20);
        assert_eq!(poses[0].pitch_degrees, -7.5);
        assert_eq!(poses[0].range_meters, 22.0);
        assert!(poses
            .iter()
            .all(|p| (0.0..360.0).contains(&p.smoothed_heading_degrees)));
    }

    #[test]
    fn kinematic_drive_accelerates_slows_for_sharp_corner_and_stops_at_end() {
        let coords = vec![[106.800, -6.170], [106.800, -6.175], [106.805, -6.175]];
        let idx = RouteIndex::from_geojson_coords(&coords).unwrap();
        let profile = simulate_kinematic_drive(&idx, &KinematicConfig::default());
        assert_eq!(profile.samples.len(), 240);
        assert_eq!(profile.samples.first().unwrap().speed_mps, 0.0);
        assert_eq!(profile.samples.last().unwrap().speed_mps, 0.0);
        assert!(profile.max_speed_mps > 8.0);
        // Corner near midpoint should have slower speed than straight peak
        let mid_speed = profile.samples[120].speed_mps;
        assert!(mid_speed < profile.max_speed_mps);
        assert!(profile.total_simulated_seconds > 30.0);
    }
}

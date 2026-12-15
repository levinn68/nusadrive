use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Instant;

use axum::{
    extract::{Request, State},
    http::{header, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use nusadrive_geospatial::RouteContinuityReport;
use nusadrive_route_engine::{
    process_route_geometry, DetectedTurn, ProcessedRouteSummary, RouteIndex, RouteSample,
};
use nusadrive_simulation_engine::{
    generate_camera_trajectory, simulate_kinematic_drive, CameraPose, CameraPreset,
    KinematicConfig, KinematicProfileResult,
};
use serde::{Deserialize, Serialize};
use tower_http::limit::RequestBodyLimitLayer;
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;

#[derive(Clone)]
pub struct AppState {
    pub auth_token: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct HealthResponse {
    status: &'static str,
    service: &'static str,
    version: &'static str,
    auth_enforced: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProcessRouteRequest {
    coordinates: Vec<[f64; 2]>,
    simplify_epsilon_degrees: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProcessRouteResponse {
    summary: ProcessedRouteSummary,
    processing_time_ms: f64,
    engine: &'static str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AnalyzeRouteRequest {
    coordinates: Vec<[f64; 2]>,
    min_turn_angle_degrees: Option<f64>,
    max_gap_meters: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AnalyzeRouteResponse {
    total_distance_meters: f64,
    vertex_count: usize,
    continuity: RouteContinuityReport,
    turns: Vec<DetectedTurn>,
    processing_time_ms: f64,
    engine: &'static str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SampleRouteRequest {
    coordinates: Vec<[f64; 2]>,
    sample_count: Option<usize>,
    adaptive: Option<bool>,
    max_step_meters: Option<f64>,
    min_step_meters: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SampleRouteResponse {
    samples: Vec<RouteSample>,
    total_distance_meters: f64,
    processing_time_ms: f64,
    engine: &'static str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrajectoryRequest {
    coordinates: Vec<[f64; 2]>,
    sample_count: Option<usize>,
    camera_preset: Option<CameraPreset>,
    smoothing_alpha: Option<f64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct TrajectoryResponse {
    poses: Vec<CameraPose>,
    processing_time_ms: f64,
    engine: &'static str,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct KinematicsRequest {
    coordinates: Vec<[f64; 2]>,
    max_speed_mps: Option<f64>,
    max_accel_mps2: Option<f64>,
    max_decel_mps2: Option<f64>,
    max_lateral_accel_mps2: Option<f64>,
    profile_samples: Option<usize>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct KinematicsResponse {
    profile: KinematicProfileResult,
    processing_time_ms: f64,
    engine: &'static str,
}

#[derive(Debug, Serialize)]
struct ErrorBody {
    error: String,
}

/// Constant-time string comparison to avoid timing side-channels on bearer token checks.
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

async fn require_bearer_auth(
    State(state): State<Arc<AppState>>,
    request: Request,
    next: Next,
) -> Response {
    if let Some(expected_token) = &state.auth_token {
        let header_val = request
            .headers()
            .get(header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok());

        let authorized = header_val
            .and_then(|v| v.strip_prefix("Bearer "))
            .map(|provided| constant_time_eq(provided.as_bytes(), expected_token.as_bytes()))
            .unwrap_or(false);

        if !authorized {
            return (
                StatusCode::UNAUTHORIZED,
                Json(ErrorBody {
                    error: "Unauthorized: valid Bearer token required.".to_string(),
                }),
            )
                .into_response();
        }
    }
    next.run(request).await
}

fn validate_vertex_bounds(coords: &[[f64; 2]]) -> Result<(), (StatusCode, Json<ErrorBody>)> {
    if coords.len() < 2 {
        return Err((
            StatusCode::BAD_REQUEST,
            Json(ErrorBody {
                error: "At least 2 coordinate pairs are required.".to_string(),
            }),
        ));
    }
    if coords.len() > 200_000 {
        return Err((
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(ErrorBody {
                error: "Route exceeds maximum supported vertex count (200,000).".to_string(),
            }),
        ));
    }
    Ok(())
}

async fn health_handler(State(state): State<Arc<AppState>>) -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        service: "nusadrive-engine-api",
        version: env!("CARGO_PKG_VERSION"),
        auth_enforced: state.auth_token.is_some(),
    })
}

async fn process_route_handler(
    Json(payload): Json<ProcessRouteRequest>,
) -> Result<Json<ProcessRouteResponse>, (StatusCode, Json<ErrorBody>)> {
    validate_vertex_bounds(&payload.coordinates)?;

    let started = Instant::now();
    let summary = process_route_geometry(&payload.coordinates, payload.simplify_epsilon_degrees)
        .map_err(|e| {
            (
                StatusCode::BAD_REQUEST,
                Json(ErrorBody {
                    error: e.to_string(),
                }),
            )
        })?;
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;

    Ok(Json(ProcessRouteResponse {
        summary,
        processing_time_ms: (elapsed_ms * 1000.0).round() / 1000.0,
        engine: "rust",
    }))
}

async fn analyze_route_handler(
    Json(payload): Json<AnalyzeRouteRequest>,
) -> Result<Json<AnalyzeRouteResponse>, (StatusCode, Json<ErrorBody>)> {
    validate_vertex_bounds(&payload.coordinates)?;

    let started = Instant::now();
    let index = RouteIndex::from_geojson_coords(&payload.coordinates).map_err(|e| {
        (
            StatusCode::BAD_REQUEST,
            Json(ErrorBody {
                error: e.to_string(),
            }),
        )
    })?;
    let continuity = index.check_continuity(payload.max_gap_meters.unwrap_or(2_500.0));
    let turns = index.detect_turns(payload.min_turn_angle_degrees.unwrap_or(30.0));
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;

    Ok(Json(AnalyzeRouteResponse {
        total_distance_meters: index.total_distance_meters(),
        vertex_count: index.vertex_count(),
        continuity,
        turns,
        processing_time_ms: (elapsed_ms * 1000.0).round() / 1000.0,
        engine: "rust",
    }))
}

async fn sample_route_handler(
    Json(payload): Json<SampleRouteRequest>,
) -> Result<Json<SampleRouteResponse>, (StatusCode, Json<ErrorBody>)> {
    validate_vertex_bounds(&payload.coordinates)?;
    let sample_count = payload.sample_count.unwrap_or(100).clamp(2, 20_000);
    let started = Instant::now();
    let index = RouteIndex::from_geojson_coords(&payload.coordinates).map_err(|e| {
        (
            StatusCode::BAD_REQUEST,
            Json(ErrorBody {
                error: e.to_string(),
            }),
        )
    })?;
    let samples = if payload.adaptive.unwrap_or(false) {
        index.sample_adaptive(
            payload.max_step_meters.unwrap_or(60.0),
            payload.min_step_meters.unwrap_or(12.0),
        )
    } else {
        index.sample_uniform(sample_count)
    };
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;

    Ok(Json(SampleRouteResponse {
        samples,
        total_distance_meters: index.total_distance_meters(),
        processing_time_ms: (elapsed_ms * 1000.0).round() / 1000.0,
        engine: "rust",
    }))
}

async fn trajectory_handler(
    Json(payload): Json<TrajectoryRequest>,
) -> Result<Json<TrajectoryResponse>, (StatusCode, Json<ErrorBody>)> {
    validate_vertex_bounds(&payload.coordinates)?;
    let sample_count = payload.sample_count.unwrap_or(120).clamp(2, 20_000);
    let preset = payload.camera_preset.unwrap_or(CameraPreset::Follow);
    let alpha = payload.smoothing_alpha.unwrap_or(0.25);

    let started = Instant::now();
    let index = RouteIndex::from_geojson_coords(&payload.coordinates).map_err(|e| {
        (
            StatusCode::BAD_REQUEST,
            Json(ErrorBody {
                error: e.to_string(),
            }),
        )
    })?;
    let poses = generate_camera_trajectory(&index, sample_count, preset, alpha);
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;

    Ok(Json(TrajectoryResponse {
        poses,
        processing_time_ms: (elapsed_ms * 1000.0).round() / 1000.0,
        engine: "rust",
    }))
}

async fn kinematics_handler(
    Json(payload): Json<KinematicsRequest>,
) -> Result<Json<KinematicsResponse>, (StatusCode, Json<ErrorBody>)> {
    validate_vertex_bounds(&payload.coordinates)?;
    let defaults = KinematicConfig::default();
    let config = KinematicConfig {
        max_speed_mps: payload.max_speed_mps.unwrap_or(defaults.max_speed_mps),
        max_accel_mps2: payload.max_accel_mps2.unwrap_or(defaults.max_accel_mps2),
        max_decel_mps2: payload.max_decel_mps2.unwrap_or(defaults.max_decel_mps2),
        max_lateral_accel_mps2: payload
            .max_lateral_accel_mps2
            .unwrap_or(defaults.max_lateral_accel_mps2),
        profile_samples: payload.profile_samples.unwrap_or(defaults.profile_samples),
    };

    let started = Instant::now();
    let index = RouteIndex::from_geojson_coords(&payload.coordinates).map_err(|e| {
        (
            StatusCode::BAD_REQUEST,
            Json(ErrorBody {
                error: e.to_string(),
            }),
        )
    })?;
    let profile = simulate_kinematic_drive(&index, &config);
    let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;

    Ok(Json(KinematicsResponse {
        profile,
        processing_time_ms: (elapsed_ms * 1000.0).round() / 1000.0,
        engine: "rust",
    }))
}

pub fn build_router(state: Arc<AppState>) -> Router {
    let protected_v1 = Router::new()
        .route("/routes/process", post(process_route_handler))
        .route("/routes/analyze", post(analyze_route_handler))
        .route("/routes/sample", post(sample_route_handler))
        .route("/simulation/trajectory", post(trajectory_handler))
        .route("/simulation/kinematics", post(kinematics_handler))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            require_bearer_auth,
        ));

    Router::new()
        .route("/health", get(health_handler))
        .nest("/v1", protected_v1)
        .layer(RequestBodyLimitLayer::new(8 * 1024 * 1024)) // 8 MiB max payload
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let host = std::env::var("RUST_ENGINE_HOST").unwrap_or_else(|_| "127.0.0.1".to_string());
    let port: u16 = std::env::var("RUST_ENGINE_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(8090);
    let auth_token = std::env::var("RUST_ENGINE_TOKEN")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let state = Arc::new(AppState { auth_token });
    let app = build_router(state);
    let addr: SocketAddr = format!("{host}:{port}")
        .parse()
        .expect("invalid RUST_ENGINE_HOST or RUST_ENGINE_PORT");

    tracing::info!("Starting nusadrive-engine-api on http://{addr}");
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .expect("failed to bind TCP listener");
    axum::serve(listener, app).await.expect("server error");
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    #[tokio::test]
    async fn health_endpoint_succeeds_without_auth() {
        let app = build_router(Arc::new(AppState {
            auth_token: Some("secret-token".to_string()),
        }));
        let res = app
            .oneshot(
                Request::builder()
                    .uri("/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn protected_route_rejects_missing_or_wrong_bearer_token() {
        let app = build_router(Arc::new(AppState {
            auth_token: Some("secret-token".to_string()),
        }));
        let res = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/routes/process")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        r#"{"coordinates":[[106.8,-6.17],[106.82,-6.19]]}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn process_route_returns_geodesic_summary_with_valid_token() {
        let app = build_router(Arc::new(AppState {
            auth_token: Some("secret-token".to_string()),
        }));
        let res = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/routes/process")
                    .header(header::CONTENT_TYPE, "application/json")
                    .header(header::AUTHORIZATION, "Bearer secret-token")
                    .body(Body::from(
                        r#"{"coordinates":[[106.8272,-6.1754],[106.825,-6.185],[106.823,-6.195]],"simplifyEpsilonDegrees":0.00001}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["engine"], "rust");
        assert!(json["summary"]["totalDistanceMeters"].as_f64().unwrap() > 2100.0);
        assert_eq!(json["summary"]["continuity"]["isContinuous"], true);
    }

    #[tokio::test]
    async fn kinematics_and_analyze_endpoints_work_with_valid_token() {
        let app = build_router(Arc::new(AppState {
            auth_token: Some("secret-token".to_string()),
        }));
        let body = r#"{"coordinates":[[106.800,-6.170],[106.800,-6.175],[106.805,-6.175]]}"#;
        let res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/simulation/kinematics")
                    .header(header::CONTENT_TYPE, "application/json")
                    .header(header::AUTHORIZATION, "Bearer secret-token")
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(json["engine"], "rust");
        assert!(json["profile"]["totalSimulatedSeconds"].as_f64().unwrap() > 20.0);

        let res2 = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/routes/analyze")
                    .header(header::CONTENT_TYPE, "application/json")
                    .header(header::AUTHORIZATION, "Bearer secret-token")
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res2.status(), StatusCode::OK);
        let bytes2 = res2.into_body().collect().await.unwrap().to_bytes();
        let json2: serde_json::Value = serde_json::from_slice(&bytes2).unwrap();
        assert_eq!(json2["turns"].as_array().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn rejects_invalid_insufficient_coordinates() {
        let app = build_router(Arc::new(AppState {
            auth_token: Some("secret-token".to_string()),
        }));
        let res = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/v1/routes/process")
                    .header(header::CONTENT_TYPE, "application/json")
                    .header(header::AUTHORIZATION, "Bearer secret-token")
                    .body(Body::from(r#"{"coordinates":[[106.8,-6.17]]}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::BAD_REQUEST);
    }
}

use criterion::{black_box, criterion_group, criterion_main, Criterion};
use nusadrive_route_engine::{process_route_geometry, RouteIndex};

fn generate_synthetic_route(vertices: usize) -> Vec<[f64; 2]> {
    (0..vertices)
        .map(|i| {
            let t = i as f64 / vertices as f64;
            let lng = 106.75 + t * 0.45 + (t * 40.0).sin() * 0.002;
            let lat = -6.15 - t * 0.35 + (t * 25.0).cos() * 0.002;
            [lng, lat]
        })
        .collect()
}

fn bench_route_processing(c: &mut Criterion) {
    let coords_10k = generate_synthetic_route(10_000);
    let index_10k = RouteIndex::from_geojson_coords(&coords_10k).unwrap();

    c.bench_function("process_route_10k_vertices_rdp", |b| {
        b.iter(|| process_route_geometry(black_box(&coords_10k), Some(0.00005)).unwrap())
    });

    c.bench_function("sample_5k_uniform_from_10k_route", |b| {
        b.iter(|| index_10k.sample_uniform(black_box(5_000)))
    });

    c.bench_function("sample_adaptive_10k_route", |b| {
        b.iter(|| index_10k.sample_adaptive(black_box(60.0), black_box(12.0)))
    });

    c.bench_function("detect_turns_10k_route", |b| {
        b.iter(|| index_10k.detect_turns(black_box(30.0)))
    });
}

criterion_group!(benches, bench_route_processing);
criterion_main!(benches);

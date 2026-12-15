# Multi-stage production Dockerfile for nusadrive-engine-api
# Deploy as an independent container/sidecar alongside the Next.js frontend.

FROM rust:1.85-slim-bookworm AS builder
WORKDIR /app
COPY . .
RUN cargo build --release --bin nusadrive-engine-api

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 1001 --create-home nusadrive

USER nusadrive
WORKDIR /home/nusadrive
COPY --from=builder /app/target/release/nusadrive-engine-api /usr/local/bin/nusadrive-engine-api

ENV RUST_ENGINE_HOST=0.0.0.0
ENV RUST_ENGINE_PORT=8090
EXPOSE 8090

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8090/health || exit 1

ENTRYPOINT ["/usr/local/bin/nusadrive-engine-api"]

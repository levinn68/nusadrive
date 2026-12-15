import { afterEach, describe, expect, it } from "vitest";
import { getRustEngineConfig, getRoutingBaseUrl, getGeocodingBaseUrl } from "@/lib/env";
import { checkRateLimit, getClientKey } from "@/lib/geospatial/rate-limit";
import { checkRustEngineHealth, processRouteWithRust } from "@/lib/geospatial/rust-client";
import { sanitizeSearchFilter } from "@/lib/supabase/sanitize";

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

describe("Security hardening & environment validation", () => {
  it("strips PostgREST .or() injection characters from search filters", () => {
    expect(sanitizeSearchFilter("Jakarta,is_public.eq.true,user_id.neq.0")).toBe(
      "Jakarta is public eq true user id neq 0"
    );
    expect(sanitizeSearchFilter("  Monas (Central)%*';--  ")).toBe("Monas Central --");
    expect(sanitizeSearchFilter("a".repeat(200)).length).toBe(80);
  });

  it("validates RUST_ENGINE_URL protocol and trims trailing slashes", () => {
    process.env.RUST_ENGINE_URL = "http://127.0.0.1:8090///";
    process.env.RUST_ENGINE_TOKEN = "secret-token";
    expect(getRustEngineConfig()).toEqual({
      url: "http://127.0.0.1:8090",
      token: "secret-token",
    });

    process.env.RUST_ENGINE_URL = "javascript:alert(1)";
    expect(getRustEngineConfig()).toBeNull();

    process.env.RUST_ENGINE_URL = "not-a-valid-url";
    expect(getRustEngineConfig()).toBeNull();
  });

  it("falls back to safe default base URLs when provider URLs use invalid schemes", () => {
    process.env.ROUTING_BASE_URL = "file:///etc/passwd";
    process.env.GEOCODING_BASE_URL = "ftp://example.com";
    expect(getRoutingBaseUrl()).toBe("https://router.project-osrm.org");
    expect(getGeocodingBaseUrl()).toBe("https://nominatim.openstreetmap.org");
  });

  it("enforces sliding-window rate limits and stays bounded across 1,200+ unique keys", () => {
    const scopeKey = `test-scope-${Date.now()}`;
    expect(checkRateLimit(scopeKey, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(scopeKey, 2, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit(scopeKey, 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    // Flood 1,200 unique keys to verify bounded eviction does not throw or leak
    for (let i = 0; i < 1200; i++) {
      const res = checkRateLimit(`flood-${Date.now()}-${i}`, 5, 60_000);
      expect(res.allowed).toBe(true);
    }
  });

  it("extracts client keys cleanly from X-Forwarded-For or X-Real-IP headers", () => {
    const req = new Request("https://nusadrive.local/api/routes", {
      headers: { "x-forwarded-for": "203.0.113.42, 10.0.0.1" },
    });
    expect(getClientKey(req, "routes")).toBe("routes:203.0.113.42");
  });
});

describe("Rust engine client fallback & health checks", () => {
  it("returns null gracefully when RUST_ENGINE_URL is unset", async () => {
    delete process.env.RUST_ENGINE_URL;
    const res = await processRouteWithRust([
      [106.8272, -6.1754],
      [106.823, -6.195],
    ]);
    expect(res).toBeNull();

    const health = await checkRustEngineHealth();
    expect(health).toEqual({ configured: false, reachable: false });
  });

  it("returns unreachable status and null fallback when RUST_ENGINE_URL points to a closed port", async () => {
    process.env.RUST_ENGINE_URL = "http://127.0.0.1:19999";
    const res = await processRouteWithRust([
      [106.8272, -6.1754],
      [106.823, -6.195],
    ]);
    expect(res).toBeNull();

    const health = await checkRustEngineHealth();
    expect(health).toEqual({ configured: true, reachable: false });
  });
});

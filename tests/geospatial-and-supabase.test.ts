import { describe, expect, it } from "vitest";
import { checkImageryCoverage } from "@/lib/geospatial/imagery";
import { parsePostgisPoint, toPostgisPoint } from "@/lib/supabase/types";
import { GET as searchPlacesGet } from "@/app/api/places/search/route";
import { POST as routesPost } from "@/app/api/routes/route";
import { POST as coveragePost } from "@/app/api/imagery/coverage/route";

describe("PostGIS Point Conversion", () => {
  it("formats and parses EWKT and GeoJSON points", () => {
    const ewkt = toPostgisPoint({ lat: -6.1754, lng: 106.8272 });
    expect(ewkt).toBe("SRID=4326;POINT(106.8272 -6.1754)");

    expect(parsePostgisPoint(ewkt)).toEqual({ lat: -6.1754, lng: 106.8272 });
    expect(
      parsePostgisPoint({ type: "Point", coordinates: [106.8272, -6.1754] })
    ).toEqual({ lat: -6.1754, lng: 106.8272 });
  });

  it("parses PostGIS EWKB hex point with SRID 4326", () => {
    const buf = new ArrayBuffer(25);
    const view = new DataView(buf);
    view.setUint8(0, 1); // little-endian
    view.setUint32(1, 0x20000001, true); // Point with SRID
    view.setUint32(5, 4326, true);
    view.setFloat64(9, 106.8272, true);
    view.setFloat64(17, -6.1754, true);

    const hex = Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");

    const parsed = parsePostgisPoint(hex);
    expect(parsed?.lng).toBeCloseTo(106.8272, 6);
    expect(parsed?.lat).toBeCloseTo(-6.1754, 6);
  });
});

describe("Honest Imagery Coverage Verification", () => {
  it("reports fallback honestly when optional provider keys are unset", async () => {
    const prevGoogle = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    const prevServer = process.env.GOOGLE_MAPS_SERVER_KEY;
    delete process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
    delete process.env.GOOGLE_MAPS_SERVER_KEY;

    try {
      const result = await checkImageryCoverage([{ lat: -6.1754, lng: 106.8272 }]);
      expect(result.recommendedMode).toBe("fallback");
      expect(result.photorealistic3d.available).toBe(false);
      expect(result.photorealistic3d.missingEnvVars).toContain("NEXT_PUBLIC_GOOGLE_MAPS_API_KEY");
      expect(result.streetLevel.available).toBe(false);
      expect(result.fallback.available).toBe(true);
    } finally {
      if (prevGoogle !== undefined) process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY = prevGoogle;
      if (prevServer !== undefined) process.env.GOOGLE_MAPS_SERVER_KEY = prevServer;
    }
  });
});

describe("API Route Validation", () => {
  it("rejects short place search queries with HTTP 400", async () => {
    const req = new Request("http://localhost:3000/api/places/search?q=a");
    const res = await searchPlacesGet(req);
    expect(res.status).toBe(400);
  });

  it("rejects identical origin and destination on POST /api/routes", async () => {
    const req = new Request("http://localhost:3000/api/routes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        origin: { lat: -6.1754, lng: 106.8272 },
        destination: { lat: -6.1754, lng: 106.8272 },
        travelMode: "car",
      }),
    });
    const res = await routesPost(req);
    expect(res.status).toBe(400);
  });

  it("validates coordinates on POST /api/imagery/coverage", async () => {
    const badReq = new Request("http://localhost:3000/api/imagery/coverage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ points: [] }),
    });
    expect((await coveragePost(badReq)).status).toBe(400);

    const okReq = new Request("http://localhost:3000/api/imagery/coverage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ points: [{ lat: -6.1754, lng: 106.8272 }] }),
    });
    expect((await coveragePost(okReq)).status).toBe(200);
  });
});

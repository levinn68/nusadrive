import { describe, expect, it } from "vitest";
import type { NormalizedRoute } from "@/lib/geospatial/types";
import { PlaybackController } from "@/lib/simulation/playback-controller";

const SAMPLE_ROUTE: NormalizedRoute = {
  id: "test-route-1",
  name: "Via Jl. M.H. Thamrin",
  travelMode: "car",
  distanceMeters: 2200,
  durationSeconds: 100,
  geometry: {
    type: "LineString",
    coordinates: [
      [106.8272, -6.1754],
      [106.8251, -6.1852],
      [106.823, -6.195],
    ],
  },
  origin: { lat: -6.1754, lng: 106.8272 },
  destination: { lat: -6.195, lng: 106.823 },
  maneuvers: [
    {
      index: 0,
      instruction: "Depart south on Jl. M.H. Thamrin",
      roadName: "Jl. M.H. Thamrin",
      maneuverType: "depart",
      distanceMeters: 1100,
      durationSeconds: 50,
      cumulativeDistanceMeters: 0,
      location: { lat: -6.1754, lng: 106.8272 },
    },
    {
      index: 1,
      instruction: "Arrive at Bundaran HI",
      roadName: "Bundaran HI",
      maneuverType: "arrive",
      distanceMeters: 1100,
      durationSeconds: 50,
      cumulativeDistanceMeters: 1100,
      location: { lat: -6.195, lng: 106.823 },
    },
  ],
  provider: "OSRM",
  attribution: "© OpenStreetMap contributors",
  warnings: [],
};

describe("PlaybackController", () => {
  it("transitions through idle -> paused -> playing -> finished -> restart", () => {
    const ctrl = new PlaybackController();
    expect(ctrl.getSnapshot().status).toBe("idle");

    const loaded = ctrl.loadRoute(SAMPLE_ROUTE);
    expect(loaded.status).toBe("paused");
    expect(loaded.progress).toBe(0);
    expect(loaded.sample).not.toBeNull();

    ctrl.play();
    expect(ctrl.getSnapshot().status).toBe("playing");

    // Advance with 4x speed until finished
    ctrl.setPlaybackRate(4);
    for (let i = 0; i < 40; i += 1) {
      ctrl.tick(0.5);
    }

    const done = ctrl.getSnapshot();
    expect(done.status).toBe("finished");
    expect(done.progress).toBe(1);
    expect(done.remainingSeconds).toBe(0);

    const restarted = ctrl.restart();
    expect(restarted.status).toBe("paused");
    expect(restarted.progress).toBe(0);
  });

  it("updates active maneuver when seeking along the route", () => {
    const ctrl = new PlaybackController();
    ctrl.loadRoute(SAMPLE_ROUTE);

    expect(ctrl.getActiveManeuver()?.index).toBe(0);

    ctrl.seekProgress(0.75);
    expect(ctrl.getActiveManeuver()?.index).toBe(1);
  });

  it("handles empty route geometry by entering error state", () => {
    const ctrl = new PlaybackController();
    const snap = ctrl.loadRoute({
      ...SAMPLE_ROUTE,
      geometry: { type: "LineString", coordinates: [] },
    });
    expect(snap.status).toBe("error");
    expect(snap.errorMessage).toContain("no valid coordinates");
  });
});

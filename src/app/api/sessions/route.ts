import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/server";

const createSessionSchema = z.object({
  savedRouteId: z.string().uuid().nullable().optional(),
  cameraMode: z
    .enum(["cockpit", "chase", "follow", "aerial", "free"])
    .optional()
    .default("follow"),
  simulationMode: z.enum(["kinematic", "linear"]).optional().default("kinematic"),
  imageryMode: z
    .enum(["photorealistic-3d", "street-level", "fallback"])
    .optional()
    .default("fallback"),
});

export async function GET(request: Request) {
  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json({ sessions: [], configured: false }, { status: 503 });
  }
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const rawLimit = Number(searchParams.get("limit") ?? 25);
  const rawOffset = Number(searchParams.get("offset") ?? 0);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), 100) : 25;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

  const { data, error, count } = await supabase
    .from("simulation_sessions")
    .select(
      "id, saved_route_id, status, progress, elapsed_seconds, camera_mode, simulation_mode, imagery_mode, started_at, finished_at, saved_routes(name, origin_name, destination_name, distance_meters, duration_seconds, travel_mode)",
      { count: "exact" }
    )
    .eq("user_id", user.id)
    .order("started_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const sessions = data ?? [];
  const total = typeof count === "number" ? count : sessions.length;

  return NextResponse.json({
    sessions,
    configured: true,
    pagination: {
      limit,
      offset,
      total,
      hasMore: offset + sessions.length < total,
    },
  });
}

export async function POST(request: Request) {
  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = createSessionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid session payload." },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("simulation_sessions")
    .insert({
      user_id: user.id,
      saved_route_id: parsed.data.savedRouteId ?? null,
      status: "started",
      progress: 0,
      elapsed_seconds: 0,
      camera_mode: parsed.data.cameraMode,
      simulation_mode: parsed.data.simulationMode,
      imagery_mode: parsed.data.imageryMode,
    })
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message || "Failed to start simulation session." },
      { status: 500 }
    );
  }

  return NextResponse.json({ session: data }, { status: 201 });
}

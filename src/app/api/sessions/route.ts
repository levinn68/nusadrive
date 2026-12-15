import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/server";

const createSessionSchema = z.object({
  savedRouteId: z.string().uuid().nullable().optional(),
  cameraMode: z.enum(["follow", "chase", "aerial"]).optional().default("follow"),
  imageryMode: z
    .enum(["photorealistic-3d", "street-level", "fallback"])
    .optional()
    .default("fallback"),
});

export async function GET() {
  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json({ sessions: [], configured: false }, { status: 503 });
  }
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("simulation_sessions")
    .select(
      "id, saved_route_id, status, progress, elapsed_seconds, camera_mode, imagery_mode, started_at, finished_at, saved_routes(name, origin_name, destination_name, distance_meters, duration_seconds, travel_mode)"
    )
    .eq("user_id", user.id)
    .order("started_at", { ascending: false })
    .limit(40);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ sessions: data ?? [], configured: true });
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

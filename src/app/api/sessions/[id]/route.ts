import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

const updateSessionSchema = z.object({
  status: z.enum(["started", "paused", "completed", "abandoned"]).optional(),
  progress: z.number().finite().min(0).max(1).optional(),
  elapsedSeconds: z.number().finite().nonnegative().optional(),
  cameraMode: z.enum(["cockpit", "chase", "follow", "aerial", "free"]).optional(),
  simulationMode: z.enum(["kinematic", "linear"]).optional(),
  imageryMode: z.enum(["photorealistic-3d", "street-level", "fallback"]).optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid session ID." }, { status: 400 });
  }

  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("simulation_sessions")
    .select(
      "id, saved_route_id, status, progress, elapsed_seconds, camera_mode, simulation_mode, imagery_mode, started_at, finished_at"
    )
    .eq("id", id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Simulation session not found." }, { status: 404 });
  }

  return NextResponse.json({ session: data });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid session ID." }, { status: 400 });
  }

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

  const parsed = updateSessionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid session update payload." },
      { status: 400 }
    );
  }

  const updateFields: Record<string, unknown> = {};
  if (parsed.data.status !== undefined) {
    updateFields.status = parsed.data.status;
    if (parsed.data.status === "completed" || parsed.data.status === "abandoned") {
      updateFields.finished_at = new Date().toISOString();
    }
  }
  if (parsed.data.progress !== undefined) updateFields.progress = parsed.data.progress;
  if (parsed.data.elapsedSeconds !== undefined) {
    updateFields.elapsed_seconds = parsed.data.elapsedSeconds;
  }
  if (parsed.data.cameraMode !== undefined) updateFields.camera_mode = parsed.data.cameraMode;
  if (parsed.data.simulationMode !== undefined) {
    updateFields.simulation_mode = parsed.data.simulationMode;
  }
  if (parsed.data.imageryMode !== undefined) updateFields.imagery_mode = parsed.data.imageryMode;

  if (Object.keys(updateFields).length === 0) {
    return NextResponse.json(
      { error: "At least one updatable session field must be provided." },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("simulation_sessions")
    .update(updateFields)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Simulation session not found." }, { status: 404 });
  }

  return NextResponse.json({ session: data });
}

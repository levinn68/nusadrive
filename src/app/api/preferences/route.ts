import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/server";

const updatePreferencesSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  preferredTransport: z.enum(["car", "motorcycle", "bus", "walking", "cycling"]).optional(),
  preferredCamera: z.enum(["cockpit", "chase", "follow", "aerial", "free"]).optional(),
  preferredImagery: z.enum(["auto", "photorealistic-3d", "street-level"]).optional(),
  simulationMode: z.enum(["kinematic", "linear"]).optional(),
  playbackRate: z.union([z.literal(0.5), z.literal(1), z.literal(2), z.literal(4)]).optional(),
  units: z.enum(["metric", "imperial"]).optional(),
});

export async function GET() {
  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json({ configured: false, profile: null, preferences: null }, { status: 503 });
  }
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const [profileRes, prefsRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle(),
  ]);

  if (profileRes.error) {
    return NextResponse.json({ error: profileRes.error.message }, { status: 500 });
  }
  if (prefsRes.error) {
    return NextResponse.json({ error: prefsRes.error.message }, { status: 500 });
  }

  return NextResponse.json({
    configured: true,
    email: user.email,
    profile: profileRes.data,
    preferences: prefsRes.data,
  });
}

export async function PATCH(request: Request) {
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

  const parsed = updatePreferencesSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid preferences payload." },
      { status: 400 }
    );
  }

  const v = parsed.data;
  if (v.displayName !== undefined) {
    const { error } = await supabase
      .from("profiles")
      .upsert({ id: user.id, display_name: v.displayName }, { onConflict: "id" });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  const prefPatch: Record<string, unknown> = { user_id: user.id };
  if (v.preferredTransport !== undefined) prefPatch.preferred_transport = v.preferredTransport;
  if (v.preferredCamera !== undefined) prefPatch.preferred_camera = v.preferredCamera;
  if (v.preferredImagery !== undefined) prefPatch.preferred_imagery = v.preferredImagery;
  if (v.simulationMode !== undefined) prefPatch.simulation_mode = v.simulationMode;
  if (v.playbackRate !== undefined) prefPatch.playback_rate = v.playbackRate;
  if (v.units !== undefined) prefPatch.units = v.units;

  if (Object.keys(prefPatch).length > 1) {
    const { error } = await supabase
      .from("user_preferences")
      .upsert(prefPatch, { onConflict: "user_id" });
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }

  const [profileRes, prefsRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
    supabase.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle(),
  ]);

  return NextResponse.json({
    profile: profileRes.data,
    preferences: prefsRes.data,
  });
}

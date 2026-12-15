import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { parsePostgisPoint, type SavedRouteRow } from "@/lib/supabase/types";

const uuidSchema = z.string().uuid();

const updateRouteSchema = z
  .object({
    name: z.string().trim().min(1, "Name cannot be empty.").max(120).optional(),
    isPublic: z.boolean().optional(),
  })
  .refine((data) => data.name !== undefined || data.isPublic !== undefined, {
    message: "Provide at least one field to update.",
  });

function serializeSavedRoute(row: SavedRouteRow, currentUserId: string | null) {
  return {
    id: row.id,
    userId: row.user_id,
    isOwner: currentUserId !== null && row.user_id === currentUserId,
    name: row.name,
    originName: row.origin_name,
    origin: parsePostgisPoint(row.origin_location),
    destinationName: row.destination_name,
    destination: parsePostgisPoint(row.destination_location),
    travelMode: row.travel_mode,
    distanceMeters: Number(row.distance_meters),
    durationSeconds: Number(row.duration_seconds),
    routeGeojson: row.route_geojson,
    provider: row.provider,
    attribution: row.attribution,
    isPublic: row.is_public,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid route ID." }, { status: 400 });
  }

  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }

  const { data, error } = await supabase
    .from("saved_routes")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Saved route not found." }, { status: 404 });
  }

  return NextResponse.json({
    route: serializeSavedRoute(data as SavedRouteRow, user?.id ?? null),
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid route ID." }, { status: 400 });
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

  const parsed = updateRouteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update payload." },
      { status: 400 }
    );
  }

  const updateFields: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) updateFields.name = parsed.data.name;
  if (parsed.data.isPublic !== undefined) updateFields.is_public = parsed.data.isPublic;

  const { data, error } = await supabase
    .from("saved_routes")
    .update(updateFields)
    .eq("id", id)
    .eq("user_id", user.id)
    .select("*")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Saved route not found or not owned by you." }, { status: 404 });
  }

  return NextResponse.json({
    route: serializeSavedRoute(data as SavedRouteRow, user.id),
  });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid route ID." }, { status: 400 });
  }

  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { error } = await supabase
    .from("saved_routes")
    .delete()
    .eq("id", id)
    .eq("user_id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ deleted: true, id });
}

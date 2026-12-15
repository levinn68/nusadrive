import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { parsePostgisPoint, toPostgisPoint, type SavedRouteRow } from "@/lib/supabase/types";
import { sanitizeSearchFilter } from "@/lib/supabase/sanitize";

const MAX_SAVED_ROUTE_COORDS = 50_000;

const createSavedRouteSchema = z.object({
  name: z.string().trim().min(1, "Route name is required.").max(120),
  originName: z.string().trim().min(1).max(200),
  origin: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }),
  destinationName: z.string().trim().min(1).max(200),
  destination: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }),
  travelMode: z.enum(["car", "motorcycle", "bus", "walking", "cycling"]),
  distanceMeters: z.number().finite().nonnegative(),
  durationSeconds: z.number().finite().nonnegative(),
  routeGeojson: z.object({
    type: z.literal("LineString"),
    coordinates: z
      .array(z.tuple([z.number().finite().min(-180).max(180), z.number().finite().min(-90).max(90)]))
      .min(2, "Route must contain at least 2 coordinates.")
      .max(MAX_SAVED_ROUTE_COORDS, `Route exceeds maximum of ${MAX_SAVED_ROUTE_COORDS} vertices.`),
  }),
  provider: z.string().trim().min(1).max(120),
  attribution: z.string().trim().min(1).max(300),
  isPublic: z.boolean().optional().default(false),
});

function serializeSavedRoute(row: SavedRouteRow, currentUserId: string | null) {
  const isOwner = currentUserId !== null && row.user_id === currentUserId;
  return {
    id: row.id,
    isOwner,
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

export async function GET(request: Request) {
  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json(
      {
        routes: [],
        configured: false,
        error: "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
      },
      { status: 503 }
    );
  }

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") || "mine";
  const safeSearch = sanitizeSearchFilter(searchParams.get("q") || "");
  const rawLimit = Number(searchParams.get("limit") ?? 25);
  const rawOffset = Number(searchParams.get("offset") ?? 0);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.floor(rawLimit)), 100) : 25;
  const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.floor(rawOffset)) : 0;

  let query = supabase
    .from("saved_routes")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (scope === "public") {
    query = query.eq("is_public", true);
  } else {
    if (!user) {
      return NextResponse.json({ error: "Authentication required to view personal routes." }, { status: 401 });
    }
    query = query.eq("user_id", user.id);
  }

  if (safeSearch) {
    const pattern = `%${safeSearch}%`;
    query = query.or(
      `name.ilike.${pattern},origin_name.ilike.${pattern},destination_name.ilike.${pattern}`
    );
  }

  const { data, error, count } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const routes = ((data ?? []) as SavedRouteRow[]).map((row) =>
    serializeSavedRoute(row, user?.id ?? null)
  );
  const total = typeof count === "number" ? count : routes.length;

  return NextResponse.json({
    routes,
    configured: true,
    pagination: {
      limit,
      offset,
      total,
      hasMore: offset + routes.length < total,
    },
  });
}

export async function POST(request: Request) {
  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json(
      { error: "Supabase is not configured. Saving routes is currently unavailable." },
      { status: 503 }
    );
  }
  if (!user) {
    return NextResponse.json({ error: "Sign in to save routes." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = createSavedRouteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid saved route payload." },
      { status: 400 }
    );
  }

  const v = parsed.data;
  const { data, error } = await supabase
    .from("saved_routes")
    .insert({
      user_id: user.id,
      name: v.name,
      origin_name: v.originName,
      origin_location: toPostgisPoint(v.origin),
      destination_name: v.destinationName,
      destination_location: toPostgisPoint(v.destination),
      travel_mode: v.travelMode,
      distance_meters: v.distanceMeters,
      duration_seconds: v.durationSeconds,
      route_geojson: v.routeGeojson,
      provider: v.provider,
      attribution: v.attribution,
      is_public: v.isPublic,
    })
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message || "Failed to save route." },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { route: serializeSavedRoute(data as SavedRouteRow, user.id) },
    { status: 201 }
  );
}

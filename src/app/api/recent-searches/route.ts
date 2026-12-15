import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { parsePostgisPoint, toPostgisPoint, type RecentSearchRow } from "@/lib/supabase/types";

const createRecentSearchSchema = z.object({
  query: z.string().trim().min(1).max(160),
  placeName: z.string().trim().min(1).max(200),
  formattedAddress: z.string().trim().max(300).optional().nullable(),
  location: z.object({
    lat: z.number().finite().min(-90).max(90),
    lng: z.number().finite().min(-180).max(180),
  }),
});

export async function GET() {
  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json({ searches: [], configured: false }, { status: 503 });
  }
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("recent_searches")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(20);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const searches = ((data ?? []) as RecentSearchRow[]).map((row) => ({
    id: row.id,
    query: row.query,
    placeName: row.place_name,
    formattedAddress: row.formatted_address,
    location: parsePostgisPoint(row.location),
    createdAt: row.created_at,
  }));

  return NextResponse.json({ searches, configured: true });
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

  const parsed = createRecentSearchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid recent search payload." },
      { status: 400 }
    );
  }

  const { data, error } = await supabase
    .from("recent_searches")
    .insert({
      user_id: user.id,
      query: parsed.data.query,
      place_name: parsed.data.placeName,
      formatted_address: parsed.data.formattedAddress ?? null,
      location: toPostgisPoint(parsed.data.location),
    })
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message || "Failed to save recent search." },
      { status: 500 }
    );
  }

  return NextResponse.json({ search: data }, { status: 201 });
}

export async function DELETE() {
  const { supabase, user, configured } = await getAuthenticatedUser();
  if (!configured || !supabase) {
    return NextResponse.json({ error: "Supabase is not configured." }, { status: 503 });
  }
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { error } = await supabase.from("recent_searches").delete().eq("user_id", user.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ cleared: true });
}

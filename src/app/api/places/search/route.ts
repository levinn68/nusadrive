import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeocodingProvider, GeocodingError } from "@/lib/geospatial/geocoding";
import { checkRateLimit, getClientKey } from "@/lib/geospatial/rate-limit";

const querySchema = z.object({
  q: z.string().trim().min(2, "Search query must be at least 2 characters.").max(160),
  limit: z.coerce.number().int().min(1).max(10).optional().default(6),
});

export async function GET(request: Request) {
  const rate = checkRateLimit(getClientKey(request, "places-search"), 25, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many place searches. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    q: searchParams.get("q") ?? "",
    limit: searchParams.get("limit") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid search query." },
      { status: 400 }
    );
  }

  const provider = createGeocodingProvider();
  try {
    const results = await provider.searchPlaces(parsed.data.q, parsed.data.limit);
    return NextResponse.json({
      query: parsed.data.q,
      results,
      provider: provider.name,
      attribution: provider.attribution,
    });
  } catch (error) {
    if (error instanceof GeocodingError) {
      return NextResponse.json(
        { error: error.message, provider: error.provider },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Unexpected error while searching places." },
      { status: 500 }
    );
  }
}

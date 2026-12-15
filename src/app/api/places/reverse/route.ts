import { NextResponse } from "next/server";
import { z } from "zod";
import { createGeocodingProvider, GeocodingError } from "@/lib/geospatial/geocoding";
import { checkRateLimit, getClientKey } from "@/lib/geospatial/rate-limit";

const reverseQuerySchema = z.object({
  lat: z.coerce.number().finite().min(-90).max(90),
  lng: z.coerce.number().finite().min(-180).max(180),
});

export async function GET(request: Request) {
  const rate = checkRateLimit(getClientKey(request, "places-reverse"), 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many reverse geocoding requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  const { searchParams } = new URL(request.url);
  const parsed = reverseQuerySchema.safeParse({
    lat: searchParams.get("lat"),
    lng: searchParams.get("lng"),
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid lat (-90..90) and lng (-180..180) query parameters are required." },
      { status: 400 }
    );
  }

  const provider = createGeocodingProvider();
  if (!provider.reverseGeocode) {
    return NextResponse.json(
      { error: "Reverse geocoding is not supported by the active provider." },
      { status: 501 }
    );
  }

  try {
    const place = await provider.reverseGeocode(parsed.data.lat, parsed.data.lng);
    return NextResponse.json({
      place,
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
      { error: "Unexpected error during reverse geocoding." },
      { status: 500 }
    );
  }
}

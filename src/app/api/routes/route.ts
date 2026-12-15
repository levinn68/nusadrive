import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientKey } from "@/lib/geospatial/rate-limit";
import { createRoutingProvider, RoutingError } from "@/lib/geospatial/routing";

const geoPointSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
});

const routeRequestSchema = z.object({
  origin: geoPointSchema,
  destination: geoPointSchema,
  travelMode: z
    .enum(["car", "motorcycle", "bus", "walking", "cycling"])
    .optional()
    .default("car"),
  alternatives: z.boolean().optional().default(true),
});

export async function POST(request: Request) {
  const rate = checkRateLimit(getClientKey(request, "routes-calc"), 20, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many route requests. Please wait a moment and try again." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = routeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid route request payload." },
      { status: 400 }
    );
  }

  const { origin, destination, travelMode, alternatives } = parsed.data;
  if (Math.abs(origin.lat - destination.lat) < 1e-6 && Math.abs(origin.lng - destination.lng) < 1e-6) {
    return NextResponse.json(
      { error: "Origin and destination must be different locations." },
      { status: 400 }
    );
  }

  const provider = createRoutingProvider();
  try {
    const result = await provider.calculateRoute({
      origin,
      destination,
      travelMode,
      alternatives,
    });
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof RoutingError) {
      return NextResponse.json(
        { error: error.message, provider: error.provider },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: "Unexpected error while calculating route." },
      { status: 500 }
    );
  }
}

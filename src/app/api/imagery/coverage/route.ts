import { NextResponse } from "next/server";
import { z } from "zod";
import { checkImageryCoverage } from "@/lib/geospatial/imagery";
import { checkRateLimit, getClientKey } from "@/lib/geospatial/rate-limit";

const coverageRequestSchema = z.object({
  points: z
    .array(
      z.object({
        lat: z.number().finite().min(-90).max(90),
        lng: z.number().finite().min(-180).max(180),
      })
    )
    .min(1, "At least one geographic coordinate is required.")
    .max(500),
});

export async function POST(request: Request) {
  const rate = checkRateLimit(getClientKey(request, "imagery-coverage"), 30, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "Too many coverage requests. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const parsed = coverageRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid imagery coverage payload." },
      { status: 400 }
    );
  }

  const coverage = await checkImageryCoverage(parsed.data.points);
  return NextResponse.json(coverage);
}

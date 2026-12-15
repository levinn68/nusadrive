import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { checkRustEngineHealth } from "@/lib/geospatial/rust-client";

export async function GET() {
  const rustEngine = await checkRustEngineHealth();

  return NextResponse.json({
    status: "ok",
    service: "nusadrive-web",
    timestamp: new Date().toISOString(),
    supabase: {
      configured: isSupabaseConfigured(),
    },
    rustEngine,
  });
}

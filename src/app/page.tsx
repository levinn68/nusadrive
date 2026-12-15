import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { ExploreWorkspace } from "@/components/ExploreWorkspace";

export default function HomePage() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="nd-page">
            <div className="nd-panel">Loading NUSADRIVE geospatial workspace...</div>
          </div>
        }
      >
        <ExploreWorkspace />
      </Suspense>
    </AppShell>
  );
}

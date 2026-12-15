import type { Metadata } from "next";
import { AuthProvider } from "@/components/AuthProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "NUSADRIVE — Real World. Virtual Drive.",
  description:
    "Explore real-world geography, calculate mapped road-network routes, and experience 3D virtual drives powered by CesiumJS and OpenStreetMap.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}

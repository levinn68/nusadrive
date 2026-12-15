import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "ROADSIM — Real World. Virtual Drive.", description: "Explore real places through a virtual 3D driving journey." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="id"><body>{children}</body></html>; }

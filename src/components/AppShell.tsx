"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Compass,
  Route,
  Clock,
  Settings,
  LogIn,
  UserCheck,
  Navigation,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";

const NAV_ITEMS = [
  { href: "/", label: "Explore", icon: Compass },
  { href: "/routes", label: "Saved Routes", icon: Route },
  { href: "/history", label: "History", icon: Clock },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, loading } = useAuth();

  return (
    <div className="nd-shell">
      <header className="nd-header">
        <Link href="/" className="nd-brand" aria-label="NUSADRIVE Home">
          <span className="nd-brand-mark" aria-hidden="true">
            <Navigation size={18} />
          </span>
          <span>
            NUSADRIVE
            <span className="nd-brand-sub">Real World. Virtual Drive.</span>
          </span>
        </Link>

        <nav className="nd-nav" aria-label="Primary navigation">
          {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
            const isActive =
              href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                className={`nd-nav-link ${isActive ? "active" : ""}`}
                aria-current={isActive ? "page" : undefined}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="nd-header-actions">
          {loading ? (
            <span className="nd-badge">Checking session</span>
          ) : user ? (
            <Link href="/settings" className="nd-btn" title={user.email || "Account"}>
              <UserCheck size={15} aria-hidden="true" />
              <span>{user.email?.split("@")[0] || "Account"}</span>
            </Link>
          ) : (
            <Link href="/auth" className="nd-btn nd-btn-primary">
              <LogIn size={15} aria-hidden="true" />
              <span>Sign In</span>
            </Link>
          )}
        </div>
      </header>

      <main className="nd-main">{children}</main>
    </div>
  );
}

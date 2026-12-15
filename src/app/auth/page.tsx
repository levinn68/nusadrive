"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, KeyRound, LogIn, UserPlus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type AuthMode = "signin" | "signup" | "reset";

function AuthFormContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";
  const callbackError = searchParams.get("error");
  const { supabaseConfigured } = useAuth();

  const [mode, setMode] = useState<AuthMode>("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(
    callbackError ? "Authentication callback could not be verified. Please try again." : null
  );
  const [message, setMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError(
        "Supabase authentication is not configured in this environment. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY."
      );
      return;
    }

    setSubmitting(true);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "";

      if (mode === "signin") {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInErr) {
          setError(signInErr.message);
        } else {
          router.push(nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/");
          router.refresh();
        }
      } else if (mode === "signup") {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
            data: {
              display_name: displayName.trim() || email.split("@")[0],
            },
          },
        });
        if (signUpErr) {
          setError(signUpErr.message);
        } else if (data.session) {
          router.push("/");
          router.refresh();
        } else {
          setMessage(
            "Account created. Check your inbox to confirm your email address before signing in."
          );
        }
      } else {
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${origin}/auth/callback?next=/settings`,
        });
        if (resetErr) {
          setError(resetErr.message);
        } else {
          setMessage("Password reset instructions have been sent to your email address.");
        }
      }
    } catch {
      setError("Unexpected authentication error. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="nd-page" style={{ maxWidth: 480 }}>
      <section className="nd-panel" style={{ padding: 24 }}>
        <div className="nd-eyebrow">NUSADRIVE Account</div>
        <h1 style={{ margin: "6px 0 8px", fontSize: 22 }}>
          {mode === "signin"
            ? "Sign in to NUSADRIVE"
            : mode === "signup"
              ? "Create your account"
              : "Reset your password"}
        </h1>
        <p style={{ margin: "0 0 18px", fontSize: 13, color: "var(--text-secondary)" }}>
          Save real-world road routes, sync camera preferences, and review your virtual driving
          history.
        </p>

        {!supabaseConfigured && (
          <div className="nd-alert nd-alert-warning" style={{ marginBottom: 16 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Supabase environment variables (<code>NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
              <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>) are not configured in this deployment.
              Place search, routing, and 3D exploration work without signing in.
            </span>
          </div>
        )}

        <div style={{ display: "flex", gap: 6, marginBottom: 18 }}>
          <button
            type="button"
            className={`nd-btn ${mode === "signin" ? "nd-btn-primary" : ""}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode("signin");
              setError(null);
              setMessage(null);
            }}
          >
            <LogIn size={15} />
            <span>Sign In</span>
          </button>
          <button
            type="button"
            className={`nd-btn ${mode === "signup" ? "nd-btn-primary" : ""}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode("signup");
              setError(null);
              setMessage(null);
            }}
          >
            <UserPlus size={15} />
            <span>Sign Up</span>
          </button>
          <button
            type="button"
            className={`nd-btn ${mode === "reset" ? "nd-btn-primary" : ""}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode("reset");
              setError(null);
              setMessage(null);
            }}
          >
            <KeyRound size={15} />
            <span>Reset</span>
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {mode === "signup" && (
            <div>
              <label htmlFor="display-name" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                Display Name
              </label>
              <input
                id="display-name"
                type="text"
                className="nd-input"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
              Email Address
            </label>
            <input
              id="auth-email"
              type="email"
              className="nd-input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="driver@example.com"
              required
            />
          </div>

          {mode !== "reset" && (
            <div>
              <label htmlFor="auth-password" className="nd-eyebrow" style={{ display: "block", marginBottom: 6 }}>
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                className="nd-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                minLength={6}
                required
              />
            </div>
          )}

          {error && (
            <div className="nd-alert nd-alert-error" role="alert">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{error}</span>
            </div>
          )}

          {message && (
            <div className="nd-alert nd-alert-success" role="status">
              <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{message}</span>
            </div>
          )}

          <button
            type="submit"
            className="nd-btn nd-btn-primary"
            disabled={submitting || !supabaseConfigured}
            style={{ marginTop: 6 }}
          >
            {submitting
              ? "Please wait..."
              : mode === "signin"
                ? "Sign In"
                : mode === "signup"
                  ? "Create Account"
                  : "Send Reset Link"}
          </button>
        </form>
      </section>
    </div>
  );
}

export default function AuthPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="nd-page">Loading authentication...</div>}>
        <AuthFormContent />
      </Suspense>
    </AppShell>
  );
}

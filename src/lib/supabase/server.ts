import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { getPublicSupabaseConfig } from "@/lib/env";

export async function createSupabaseServerClient(): Promise<SupabaseClient | null> {
  const config = getPublicSupabaseConfig();
  if (!config) return null;

  const cookieStore = await cookies();

  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot mutate cookies; middleware handles session refresh.
        }
      },
    },
  });
}

export async function getAuthenticatedUser(): Promise<{
  supabase: SupabaseClient | null;
  user: User | null;
  configured: boolean;
}> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { supabase: null, user: null, configured: false };
  }

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    return { supabase, user: null, configured: true };
  }

  return { supabase, user: data.user, configured: true };
}

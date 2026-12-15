/**
 * Strips PostgREST filter syntax characters (commas, dots, parentheses, quotes,
 * wildcards) to prevent filter injection in Supabase `.or(...)` queries.
 */
export function sanitizeSearchFilter(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

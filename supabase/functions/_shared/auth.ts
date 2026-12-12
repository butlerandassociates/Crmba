import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Who is calling an edge function. Every function here is deployed with verify_jwt off, and the public anon key is in
// the website bundle, so a function that does not run this check can be called by anyone on the internet
// (security review, Jonathan Dec 10 2026).

/** Roles that belong to Butler staff. team_member is what a self-created account would get, so it is not staff. */
export const STAFF_ROLES = ["admin", "project_manager", "sales_rep", "foreman"];

/** The "role" claim of a JWT, without verifying it (only used to decide which real check to run). */
function jwtRole(token: string): string | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "="));
    return JSON.parse(json).role ?? null;
  } catch {
    return null;
  }
}

export type Caller =
  | { kind: "service" }
  | { kind: "user"; id: string; role: string };

/**
 * Returns the caller when it is another edge function / cron job (service role key) or an active staff member,
 * otherwise a 401/403 Response to send back as is. adminOnly limits users to the admin role.
 */
export async function requireStaff(
  req: Request,
  headers: Record<string, string>,
  opts: { adminOnly?: boolean } = {},
): Promise<Caller | Response> {
  const deny = (status: number, error: string) =>
    new Response(JSON.stringify({ error }), { status, headers: { ...headers, "Content-Type": "application/json" } });

  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return deny(401, "Unauthorized");

  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (token === serviceKey) return { kind: "service" };
  // A cron job may hold a service key written differently from this function's env copy. Trust a token that claims
  // service_role only if Supabase accepts it for an admin-only call (a forged claim fails the signature check there).
  if (jwtRole(token) === "service_role") {
    const probe = createClient(Deno.env.get("SUPABASE_URL")!, token, { auth: { persistSession: false } });
    const { error: probeErr } = await probe.auth.admin.listUsers({ page: 1, perPage: 1 });
    return probeErr ? deny(401, "Unauthorized") : { kind: "service" };
  }

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
  const { data: { user }, error } = await admin.auth.getUser(token);
  if (error || !user) return deny(401, "Unauthorized");

  const { data: profile } = await admin.from("profiles").select("role, is_active").eq("id", user.id).maybeSingle();
  const role = profile?.role ?? "";
  if (!profile || profile.is_active === false || !STAFF_ROLES.includes(role)) return deny(403, "Forbidden");
  if (opts.adminOnly && role !== "admin") return deny(403, "Forbidden: admin only");
  return { kind: "user", id: user.id, role };
}

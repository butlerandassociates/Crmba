import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Installation Map (Jonathan, Dec 4 2026): turns completed clients' text addresses into map positions with the US Census
// geocoder (free, no key) and saves them in client_locations (migration 140). Called by the CRM when the map opens; only
// looks up clients with no position yet or whose address changed, a batch at a time, so repeat calls are cheap.
// Addresses the Census can't place (mostly brand-new streets) are saved as not_found and then looked up by the CRM in
// the browser (Photon / OpenStreetMap): both return 403 to Supabase's cloud servers, so they can't be called from here.

const ALLOWED_ORIGINS = ["https://crm.butlerconstruction.co", "https://client.butlerconstruction.co", "http://localhost:5173", "https://controller.butlerconstruction.co"];
const cors = (req: Request) => {
  const o = req.headers.get("origin") ?? "";
  return { "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(o) ? o : ALLOWED_ORIGINS[0], "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Vary": "Origin" };
};

const BATCH = 40;

// keep in sync with fullAddress in src/app/api/installation-map.ts (address_used must match on both sides)
const fullAddress = (c: { address?: string | null; city?: string | null; state?: string | null; zip?: string | null }) => {
  const street = (c.address ?? "").trim();
  if (!street) return "";
  const lower = street.toLowerCase();
  const parts = [street];
  // some addresses already carry the city/state/zip in the street field
  if (c.city && !lower.includes(c.city.trim().toLowerCase())) parts.push(c.city.trim());
  if (c.state && !lower.includes(c.state.trim().toLowerCase())) parts.push(c.state.trim());
  if (c.zip && !lower.includes(c.zip.trim())) parts.push(c.zip.trim());
  return parts.join(", ");
};

async function census(address: string): Promise<{ lat: number; lng: number } | null> {
  const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=${encodeURIComponent(address)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const json = await res.json();
  const m = json?.result?.addressMatches?.[0]?.coordinates;
  return m && Number.isFinite(m.x) && Number.isFinite(m.y) ? { lat: m.y, lng: m.x } : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const authHeader = req.headers.get("Authorization") ?? "";
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json({ error: "Not signed in." }, 401);

    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: clients, error } = await admin
      .from("clients")
      .select("id, address, city, state, zip")
      .eq("status", "completed")
      .eq("is_discarded", false);
    if (error) throw error;

    const { data: existing, error: locErr } = await admin.from("client_locations").select("client_id, address_used, status");
    if (locErr) throw locErr;
    const known = new Map((existing ?? []).map((l: any) => [l.client_id, l]));

    const todo = (clients ?? [])
      .map((c: any) => ({ id: c.id, address: fullAddress(c) }))
      .filter((c) => {
        if (!c.address) return false;
        const k: any = known.get(c.id);
        if (!k) return true;
        if (k.status === "manual") return false;     // a hand-placed pin is never overwritten
        return k.address_used !== c.address;
      });

    const batch = todo.slice(0, BATCH);
    let found = 0, notFound = 0;
    for (const c of batch) {
      const pos = await census(c.address).catch(() => null);
      const row = pos
        ? { client_id: c.id, lat: pos.lat, lng: pos.lng, address_used: c.address, status: "ok", source: "census", geocoded_at: new Date().toISOString() }
        : { client_id: c.id, lat: null, lng: null, address_used: c.address, status: "not_found", source: "census", geocoded_at: new Date().toISOString() };
      const { error: upErr } = await admin.from("client_locations").upsert(row, { onConflict: "client_id" });
      if (upErr) throw upErr;
      pos ? found++ : notFound++;
    }

    return json({ looked_up: batch.length, found, not_found: notFound, remaining: todo.length - batch.length });
  } catch (err: any) {
    console.error(`[geocode-client-locations] FAILED: ${err.message}`);
    return json({ error: err.message }, 500);
  }
});

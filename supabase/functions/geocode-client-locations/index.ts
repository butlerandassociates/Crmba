import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Installation Map (Jonathan, Dec 4 2026): turns completed clients' text addresses into map positions with the US Census
// geocoder (free, no key) and saves them in client_locations (migration 140). Called by the CRM when the map opens; only
// looks up clients with no position yet, whose address changed, or that were placed before matches were verified.
//
// Every Census match is checked against the client's own street name (Jonathan, Dec 6: "pins aren't showing accurately
// where addresses are"): a fuzzy match onto a different street is rejected instead of saved.
// Addresses the Census can't place are saved as not_found and then looked up by the CRM in the browser (Photon /
// OpenStreetMap return 403 to Supabase's cloud servers), or placed by hand by an admin.

const ALLOWED_ORIGINS = ["https://crm.butlerconstruction.co", "https://client.butlerconstruction.co", "http://localhost:5173", "https://controller.butlerconstruction.co"];
const cors = (req: Request) => {
  const o = req.headers.get("origin") ?? "";
  return { "Access-Control-Allow-Origin": ALLOWED_ORIGINS.includes(o) ? o : ALLOWED_ORIGINS[0], "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Vary": "Origin" };
};

const BATCH = 40;
// sources written by the verified lookup end in "2"; anything else (except manual) is looked up again once
const isVerified = (source: string | null) => source === "manual" || /2$/.test(source ?? "");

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

// keep in sync with streetCore in src/app/api/installation-map.ts
const DROP = new Set(["n", "s", "e", "w", "ne", "nw", "se", "sw", "north", "south", "east", "west", "northeast", "northwest", "southeast", "southwest",
  "dr", "drive", "rd", "road", "ln", "lane", "st", "street", "ave", "av", "avenue", "blvd", "boulevard", "cir", "circle", "ct", "court",
  "trl", "trail", "loop", "way", "pkwy", "parkway", "ter", "terrace", "pl", "place", "hwy", "highway", "cv", "cove", "pt", "point", "xing", "crossing", "run", "ridge"]);
const streetCore = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w && !DROP.has(w)).join(" ");
const splitStreet = (address: string) => {
  const first = address.split(",")[0].trim();
  const m = first.match(/^(\d+[a-z]?)\s+(.*)$/i);
  return { number: m?.[1] ?? "", core: streetCore(m ? m[2] : first) };
};
// same street when one core name contains the other ("melrose" vs "melrose", "segers trail" vs "segers")
const sameStreet = (a: string, b: string) => !!a && !!b && (a === b || a.includes(b) || b.includes(a));

async function census(address: string, wantCore: string): Promise<{ lat: number; lng: number } | null> {
  const url = `https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=${encodeURIComponent(address)}`;
  const res = await fetch(url);
  if (!res.ok) return null;
  const json = await res.json();
  for (const m of json?.result?.addressMatches ?? []) {
    const comp = m?.addressComponents ?? {};
    const core = streetCore([comp.preQualifier, comp.preType, comp.streetName].filter(Boolean).join(" "));
    const c = m?.coordinates;
    if (sameStreet(core, wantCore) && Number.isFinite(c?.x) && Number.isFinite(c?.y)) return { lat: c.y, lng: c.x };
  }
  return null;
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

    const { data: existing, error: locErr } = await admin.from("client_locations").select("client_id, address_used, status, source");
    if (locErr) throw locErr;
    const known = new Map((existing ?? []).map((l: any) => [l.client_id, l]));

    const todo = (clients ?? [])
      .map((c: any) => ({ id: c.id, address: fullAddress(c), street: (c.address ?? "").trim() }))
      .filter((c) => {
        if (!c.address) return false;
        const k: any = known.get(c.id);
        if (!k) return true;
        if (k.status === "manual") return false;     // a hand-placed pin is never overwritten
        return k.address_used !== c.address || !isVerified(k.source);
      });

    const batch = todo.slice(0, BATCH);
    let found = 0, notFound = 0;
    for (const c of batch) {
      const { core } = splitStreet(c.street);
      const pos = core ? await census(c.address, core).catch(() => null) : null;
      const row = pos
        ? { client_id: c.id, lat: pos.lat, lng: pos.lng, address_used: c.address, status: "ok", source: "census2", geocoded_at: new Date().toISOString() }
        : { client_id: c.id, lat: null, lng: null, address_used: c.address, status: "not_found", source: "none2", geocoded_at: new Date().toISOString() };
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

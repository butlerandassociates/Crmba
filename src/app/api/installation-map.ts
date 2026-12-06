/**
 * Installation Map (Completed tab) data.
 * The Completed list already loads the clients the viewer may see (role filtering included); this adds what the map
 * needs on top: scope of work, the completed date, job site photos and the saved map position.
 *
 * Map positions: the geocode-client-locations Edge Function tries the US Census geocoder. Addresses it can't place
 * (mostly brand-new streets) are looked up here in the browser through Photon / OpenStreetMap, because both refuse
 * requests from Supabase's cloud servers (403) but serve browsers. An admin's browser saves the result for everyone.
 */

import { supabase } from "@/lib/supabase";

export type MapPhoto = { id: string; url: string; name: string; mime: string | null; createdAt: string; stage: "before" | "after" | null };

/** Supabase Storage serves a public file as a download (with this file name) when ?download= is added. */
export const downloadUrl = (p: MapPhoto) => {
  try {
    const u = new URL(p.url);
    u.searchParams.set("download", p.name || "photo");
    return u.toString();
  } catch {
    return p.url;
  }
};

const STAGE_ORDER = { before: 0, after: 1 } as const;

export type MapJob = {
  clientId: string;
  name: string;
  street: string;
  cityLine: string;
  scopes: string[];
  value: number;
  completedAt: string | null;
  photos: MapPhoto[];
  lat: number | null;
  lng: number | null;
  locationStatus: "ok" | "not_found" | "manual" | "pending";
  locationSource: string | null;
  /** placed on the client's street, not the exact house (house not on public maps yet) */
  approximate: boolean;
  /** raw address parts, for the browser-side lookup */
  addr: { address: string; city: string; state: string; zip: string };
};

type Pos = { lat: number; lng: number };

const isImage = (f: any) => f.mime_type?.startsWith("image/") || /\.(jpe?g|png|webp|gif|hei[cf])$/i.test(f.file_url ?? "");

/** Same address string the Edge Function builds; saved as address_used so an address change triggers a new lookup. */
export const fullAddress = (c: { address?: string | null; city?: string | null; state?: string | null; zip?: string | null }) => {
  const street = (c.address ?? "").trim();
  if (!street) return "";
  const lower = street.toLowerCase();
  const parts = [street];
  if (c.city && !lower.includes(c.city.trim().toLowerCase())) parts.push(c.city.trim());
  if (c.state && !lower.includes(c.state.trim().toLowerCase())) parts.push(c.state.trim());
  if (c.zip && !lower.includes(c.zip.trim())) parts.push(c.zip.trim());
  return parts.join(", ");
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// keep in sync with streetCore in supabase/functions/geocode-client-locations/index.ts
const DROP = new Set(["n", "s", "e", "w", "ne", "nw", "se", "sw", "north", "south", "east", "west", "northeast", "northwest", "southeast", "southwest",
  "dr", "drive", "rd", "road", "ln", "lane", "st", "street", "ave", "av", "avenue", "blvd", "boulevard", "cir", "circle", "ct", "court",
  "trl", "trail", "loop", "way", "pkwy", "parkway", "ter", "terrace", "pl", "place", "hwy", "highway", "cv", "cove", "pt", "point", "xing", "crossing", "run", "ridge"]);
export const streetCore = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w && !DROP.has(w)).join(" ");
const splitStreet = (address: string) => {
  const first = address.split(",")[0].trim();
  const m = first.match(/^(\d+[a-z]?)\s+(.*)$/i);
  return { number: (m?.[1] ?? "").toLowerCase(), core: streetCore(m ? m[2] : first), name: m ? m[2] : first };
};
const sameStreet = (a: string, b: string) => !!a && !!b && (a === b || a.includes(b) || b.includes(a));
const inState = (p: any, state: string) => {
  const want = !state || /^(al|alabama)$/i.test(state) ? "alabama" : state.toLowerCase();
  return want.length <= 2 || (p.state ?? "").toLowerCase() === want;
};

/**
 * Exact house (house number AND street name must match the client's), or the client's own street when the house
 * itself isn't on the map yet. Photon first, then OpenStreetMap. Nothing coarser: a ZIP-centre pin is misleading.
 */
async function lookup(job: MapJob, full: string): Promise<{ pos: Pos; source: "photon2" | "nominatim2" | "street2" } | null> {
  const { number, core, name } = splitStreet(job.addr.address);
  if (!core) return null;
  const st = job.addr.state || "AL";
  const pos = (c: any): Pos | null => (c && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { lat: c[1], lng: c[0] } : null);

  const ph = await fetch(`https://photon.komoot.io/api/?limit=8&lat=34.73&lon=-86.66&q=${encodeURIComponent(full)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const feats: any[] = ph?.features ?? [];
  const house = feats.find((f) => {
    const p = f.properties ?? {};
    return inState(p, st) && number && String(p.housenumber ?? "").toLowerCase() === number && sameStreet(streetCore(p.street ?? ""), core);
  });
  if (house && pos(house.geometry?.coordinates)) return { pos: pos(house.geometry.coordinates)!, source: "photon2" };

  await sleep(1100);
  const nm = await fetch(`https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&countrycodes=us&q=${encodeURIComponent(full)}`)
    .then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const nHouse = (nm ?? []).find((h: any) => number && String(h.address?.house_number ?? "").toLowerCase() === number && sameStreet(streetCore(h.address?.road ?? ""), core));
  if (nHouse) return { pos: { lat: Number(nHouse.lat), lng: Number(nHouse.lon) }, source: "nominatim2" };

  // house not mapped yet (new build): the client's own street, matched by name, near their city/ZIP
  const sq = [name, job.addr.city, st, job.addr.zip].filter(Boolean).join(" ");
  const ps = await fetch(`https://photon.komoot.io/api/?limit=8&lat=34.73&lon=-86.66&osm_tag=highway&q=${encodeURIComponent(sq)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const street = (ps?.features ?? []).find((f: any) => {
    const p = f.properties ?? {};
    if (!inState(p, st) || !sameStreet(streetCore(p.name ?? ""), core)) return false;
    return !job.addr.zip || !p.postcode || p.postcode === job.addr.zip || (job.addr.city && (p.city ?? "").toLowerCase() === job.addr.city.toLowerCase());
  });
  if (street && pos(street.geometry?.coordinates)) return { pos: pos(street.geometry.coordinates)!, source: "street2" };
  return null;
}

export const installationMapAPI = {
  /** Census lookup (server side) for completed clients without a verified position. */
  geocodeMissing: async (): Promise<{ remaining: number; looked_up: number } | null> => {
    const { data, error } = await supabase.functions.invoke("geocode-client-locations", { body: {} });
    if (error) return null;
    return data;
  },

  /**
   * Browser-side lookup for an address the Census couldn't place (both Photon and OpenStreetMap refuse Supabase's
   * servers). Saves the outcome when the viewer may (admins), so it runs once; returns the position either way.
   */
  locateInBrowser: async (job: MapJob): Promise<{ pos: Pos; source: string } | null> => {
    const full = fullAddress(job.addr);
    if (!full) return null;
    const hit = await lookup(job, full).catch(() => null);
    // RLS lets only admins write; for anyone else the pin just shows for this visit
    await supabase.from("client_locations").upsert(
      hit
        ? { client_id: job.clientId, lat: hit.pos.lat, lng: hit.pos.lng, address_used: full, status: "ok", source: hit.source, geocoded_at: new Date().toISOString() }
        : { client_id: job.clientId, lat: null, lng: null, address_used: full, status: "not_found", source: "tried2", geocoded_at: new Date().toISOString() },
      { onConflict: "client_id" },
    );
    return hit;
  },

  /** Admin places (or corrects) a pin by hand; a manual pin is never overwritten by a lookup. */
  saveManual: async (job: MapJob, pos: Pos) => {
    const { error } = await supabase.from("client_locations").upsert(
      { client_id: job.clientId, lat: pos.lat, lng: pos.lng, address_used: fullAddress(job.addr) || "(no address)", status: "manual", source: "manual", geocoded_at: new Date().toISOString() },
      { onConflict: "client_id" },
    );
    if (error) throw new Error(error.message);
  },

  /** Map details for the given completed clients (rows from clientsAPI.getAll). */
  getJobs: async (clients: any[]): Promise<MapJob[]> => {
    const ids = clients.map((c) => c.id);
    if (ids.length === 0) return [];

    const photoQuery = (cols: string) => supabase.from("client_files").select(cols)
      .in("client_id", ids).eq("file_type", "photo").order("created_at", { ascending: true });
    const [extra, filesTagged, locations, scopeRows] = await Promise.all([
      supabase.from("clients").select("id, scope_of_work, projects(completed_at)").in("id", ids),
      photoQuery("id, client_id, file_name, file_url, file_type, mime_type, created_at, photo_stage"),
      supabase.from("client_locations").select("client_id, lat, lng, status, source, address_used").in("client_id", ids),
      // clients.scope_of_work holds scope_of_work ids (older imports hold names); inactive scopes included so old jobs still read
      supabase.from("scope_of_work").select("id, name"),
    ]);
    const scopeName = new Map((scopeRows.data ?? []).map((s: any) => [s.id, s.name]));
    if (extra.error) throw new Error(extra.error.message);
    // photo_stage exists once migration 141 has run; before that, load photos without tags
    const files: any = filesTagged.error && /photo_stage/.test(filesTagged.error.message)
      ? await photoQuery("id, client_id, file_name, file_url, file_type, mime_type, created_at")
      : filesTagged;
    if (files.error) throw new Error(files.error.message);
    // client_locations is missing until migration 140 runs: the map still loads, just without pins
    const locRows = locations.error ? [] : (locations.data ?? []);

    const extraById = new Map((extra.data ?? []).map((r: any) => [r.id, r]));
    const locById = new Map(locRows.map((l: any) => [l.client_id, l]));
    const photosById = new Map<string, MapPhoto[]>();
    for (const f of files.data ?? []) {
      if (!isImage(f)) continue;
      const list = photosById.get(f.client_id) ?? [];
      list.push({ id: f.id, url: f.file_url, name: f.file_name, mime: f.mime_type, createdAt: f.created_at, stage: f.photo_stage ?? null });
      photosById.set(f.client_id, list);
    }
    // Before photos first, then After, then untagged (each group oldest first)
    for (const list of photosById.values()) {
      list.sort((a, b) => (a.stage ? STAGE_ORDER[a.stage] : 2) - (b.stage ? STAGE_ORDER[b.stage] : 2) || a.createdAt.localeCompare(b.createdAt));
    }

    return clients.map((c) => {
      const x: any = extraById.get(c.id) ?? {};
      const addr = { address: (c.address ?? "").trim(), city: (c.city ?? "").trim(), state: (c.state ?? "").trim(), zip: (c.zip ?? "").trim() };
      let loc: any = locById.get(c.id);
      // address edited since the lookup: treat as not placed yet (old pin would be wrong)
      if (loc && loc.status !== "manual" && loc.address_used !== fullAddress(addr)) loc = null;
      const completedAt = (x.projects ?? [])
        .map((p: any) => p.completed_at)
        .filter(Boolean)
        .sort()
        .pop() ?? null;
      const cityLine = [c.city, [c.state, c.zip].filter(Boolean).join(" ")].filter((s) => s && String(s).trim()).join(", ");
      const value = (c.project_total ?? 0) > 0 ? c.project_total : (c.proposal_forecast ?? 0);
      return {
        clientId: c.id,
        name: `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "Unnamed client",
        street: addr.address,
        cityLine,
        scopes: [...new Set((Array.isArray(x.scope_of_work) ? x.scope_of_work : [])
          .filter(Boolean)
          .map((s: string) => scopeName.get(s) ?? s)
          // an id whose scope row is gone would show as a raw uuid
          .filter((s: string) => !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(s)))] as string[],
        value: Number(value) || 0,
        completedAt,
        photos: photosById.get(c.id) ?? [],
        lat: loc?.lat != null ? Number(loc.lat) : null,
        lng: loc?.lng != null ? Number(loc.lng) : null,
        locationStatus: loc ? loc.status : "pending",
        locationSource: loc?.source ?? null,
        approximate: loc?.source === "street2",
        addr,
      };
    });
  },
};

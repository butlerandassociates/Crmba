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

export type MapPhoto = { id: string; url: string; name: string; mime: string | null; createdAt: string };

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
  /** placed by street name or ZIP only (new street not on any map yet) */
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

// Photon (OpenStreetMap data, free, no key). Only accepts results in the client's state and of the expected kind.
async function photon(q: string, kind: "house" | "street" | "zip", state: string, zip: string): Promise<Pos | null> {
  const tag = kind === "street" ? "&osm_tag=highway" : kind === "zip" ? "&osm_tag=place:postcode" : "";
  const res = await fetch(`https://photon.komoot.io/api/?limit=5&lat=34.73&lon=-86.66&q=${encodeURIComponent(q)}${tag}`);
  if (!res.ok) return null;
  const json = await res.json();
  const wantState = !state || /^(al|alabama)$/i.test(state) ? "alabama" : state.toLowerCase();
  const hit = (json?.features ?? []).find((f: any) => {
    const p = f?.properties ?? {};
    if (wantState.length > 2 && (p.state ?? "").toLowerCase() !== wantState) return false;
    if (kind === "house") return !!p.housenumber;
    if (kind === "zip") return p.name === zip;
    return true;
  });
  const c = hit?.geometry?.coordinates;
  return c && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? { lat: c[1], lng: c[0] } : null;
}

async function nominatim(params: string): Promise<Pos | null> {
  const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&${params}`);
  if (!res.ok) return null;
  const hit = (await res.json())?.[0];
  const lat = Number(hit?.lat), lng = Number(hit?.lon);
  return hit && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
}

export const installationMapAPI = {
  /** Census lookup (server side) for completed clients without a position yet. */
  geocodeMissing: async (): Promise<{ remaining: number; looked_up: number } | null> => {
    const { data, error } = await supabase.functions.invoke("geocode-client-locations", { body: {} });
    if (error) return null;
    return data;
  },

  /**
   * Browser-side lookup for one address the Census couldn't place: exact address, then the street (house number
   * dropped), then the ZIP area. Saves it when the viewer is allowed to (admins); returns the position either way.
   */
  locateInBrowser: async (job: MapJob): Promise<{ pos: Pos; source: string } | null> => {
    const { address, city, state, zip: rawZip } = job.addr;
    const full = fullAddress(job.addr);
    if (!full) return null;
    const zip = rawZip || (full.match(/\b(\d{5})(?:-\d{4})?\b(?!.*\b\d{5}\b)/)?.[1] ?? "");
    const st = state || "AL";
    const streetOnly = address.split(",")[0].replace(/^\s*\d+[A-Za-z]?\s+/, "").trim();

    const steps: [string, () => Promise<Pos | null>][] = [
      ["photon", () => photon(full, "house", st, zip)],
      ["nominatim", () => nominatim(`q=${encodeURIComponent(full)}`)],
    ];
    if (streetOnly) steps.push(["approx_street", () => photon([streetOnly, city, st, zip].filter(Boolean).join(" "), "street", st, zip)]);
    if (zip) {
      steps.push(["approx_zip", () => photon(zip, "zip", st, zip)]);
      steps.push(["approx_zip", () => nominatim(`postalcode=${zip}`)]);
    }

    for (const [source, run] of steps) {
      const pos = await run().catch(() => null);
      if (pos) {
        // RLS lets only admins write; for anyone else the pin just shows for this visit
        await supabase.from("client_locations").upsert(
          { client_id: job.clientId, lat: pos.lat, lng: pos.lng, address_used: full, status: "ok", source, geocoded_at: new Date().toISOString() },
          { onConflict: "client_id" },
        );
        return { pos, source };
      }
      await sleep(source.startsWith("approx") || source === "nominatim" ? 1100 : 300);   // OpenStreetMap: 1 request/second
    }
    return null;
  },

  /** Map details for the given completed clients (rows from clientsAPI.getAll). */
  getJobs: async (clients: any[]): Promise<MapJob[]> => {
    const ids = clients.map((c) => c.id);
    if (ids.length === 0) return [];

    const [extra, files, locations, scopeRows] = await Promise.all([
      supabase.from("clients").select("id, scope_of_work, projects(completed_at)").in("id", ids),
      supabase.from("client_files").select("id, client_id, file_name, file_url, file_type, mime_type, created_at")
        .in("client_id", ids).eq("file_type", "photo").order("created_at", { ascending: true }),
      supabase.from("client_locations").select("client_id, lat, lng, status, source, address_used").in("client_id", ids),
      // clients.scope_of_work holds scope_of_work ids (older imports hold names); inactive scopes included so old jobs still read
      supabase.from("scope_of_work").select("id, name"),
    ]);
    const scopeName = new Map((scopeRows.data ?? []).map((s: any) => [s.id, s.name]));
    if (extra.error) throw new Error(extra.error.message);
    if (files.error) throw new Error(files.error.message);
    // client_locations is missing until migration 140 runs: the map still loads, just without pins
    const locRows = locations.error ? [] : (locations.data ?? []);

    const extraById = new Map((extra.data ?? []).map((r: any) => [r.id, r]));
    const locById = new Map(locRows.map((l: any) => [l.client_id, l]));
    const photosById = new Map<string, MapPhoto[]>();
    for (const f of files.data ?? []) {
      if (!isImage(f)) continue;
      const list = photosById.get(f.client_id) ?? [];
      list.push({ id: f.id, url: f.file_url, name: f.file_name, mime: f.mime_type, createdAt: f.created_at });
      photosById.set(f.client_id, list);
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
        approximate: typeof loc?.source === "string" && loc.source.startsWith("approx"),
        addr,
      };
    });
  },
};

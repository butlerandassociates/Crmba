// Meta (Facebook / Instagram) lead ads → CRM Prospect.
// Sender: Jonathan's Zapier zap "Meta lead forms to info@ email" (Facebook Lead Ads → New Lead),
// via a Webhooks by Zapier POST step that maps the lead fields below.
// Auth: x-webhook-secret header (or ?secret=) must match META_WEBHOOK_SECRET.
// Unlike the older webhooks this one fails closed: no secret set → every request is rejected.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { checkWebhookSecret } from "../_shared/webhook-secret.ts";

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// Form names look like "Outdoor Kitchen - $20K minimum"; the first match wins.
const SERVICE_MAP: [string, string][] = [
  ["outdoor kitchen", "Outdoor Kitchen"],
  ["paver",           "Pavers"],
  ["concrete",        "Concrete (Driveway, Walkway, Patio)"],
  ["driveway",        "Concrete (Driveway, Walkway, Patio)"],
  ["patio",           "Concrete (Driveway, Walkway, Patio)"],
  ["fire",            "Fire Pit/Fireplace"],
  ["retaining wall",  "Retaining Wall"],
  ["wall",            "Retaining Wall"],
  ["pergola",         "Pergola/Pavilion"],
  ["pavilion",        "Pergola/Pavilion"],
  ["landscap",        "Landscaping"],
  ["drainage",        "Drainage"],
  ["lighting",        "Outdoor Lighting"],
  ["turf",            "Artificial Grass"],
  ["artificial grass","Artificial Grass"],
  ["sod",             "Sod"],
  ["design",          "Design Services"],
];

const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());

// Meta sends "+12565550123"; store it the same way the website does: "(256) 555-0123".
const formatPhone = (raw: string): string => {
  const d = raw.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : raw;
};

// Keys we map ourselves; anything else the zap sends (new form questions) is kept as-is.
const HANDLED = new Set([
  "lead_id", "id", "full_name", "name", "first_name", "last_name", "phone", "phone_number", "email",
  "zip", "zip_code", "city", "own_home", "budget", "timeline", "form_name", "form_id",
  "ad_name", "ad_id", "adset_name", "adset_id", "campaign_name", "campaign_id", "platform", "created_time",
  "is_organic", "secret",
]);

const prettyLabel = (k: string) =>
  k.replace(/[_\-]+/g, " ").replace(/\s+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase());

serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  if (!Deno.env.get("META_WEBHOOK_SECRET")) {
    console.error("[meta] META_WEBHOOK_SECRET is not set — rejecting");
    return json(401, { error: "Unauthorized" });
  }
  const denied = checkWebhookSecret(req, "META_WEBHOOK_SECRET");
  if (denied) return denied;

  let f: Record<string, unknown>;
  try {
    const body = await req.json();
    f = (body?.data ?? body) as Record<string, unknown>;
  } catch {
    return json(400, { error: "Invalid JSON body" });
  }

  try {
    const leadId    = str(f.lead_id ?? f.id);
    const fullName  = str(f.full_name ?? f.name);
    const parts     = fullName.split(/\s+/).filter(Boolean);
    const firstName = str(f.first_name) || parts[0] || "";
    const lastName  = str(f.last_name) || parts.slice(1).join(" ");
    const phoneRaw  = str(f.phone ?? f.phone_number);
    const email     = str(f.email);

    // Meta's lead-testing tool and Zapier's "Test step" send dummy values like
    // "test lead: dummy data for full_name" — never create a client for those.
    if (/^test lead\b/i.test(fullName) || /^test lead\b/i.test(phoneRaw)) {
      console.log(`[meta] Skipped Meta dummy test lead ${leadId}`);
      return json(200, { ok: true, skipped: "meta test lead" });
    }
    if (!firstName && !email && !phoneRaw) return json(200, { ok: true, skipped: "no identifiable lead data" });

    const formName  = str(f.form_name);
    const adName    = str(f.ad_name);
    const adSet     = str(f.adset_name);
    const campaign  = str(f.campaign_name);
    const platform  = str(f.platform).toLowerCase();
    const ownHome   = str(f.own_home);
    const budget    = str(f.budget);
    const timeline  = str(f.timeline);
    const zip       = str(f.zip ?? f.zip_code);
    const city      = str(f.city);
    const isInstagram = platform === "ig" || platform.includes("instagram");
    const sourceName  = isInstagram ? "Instagram" : "Facebook";

    const lower = formName.toLowerCase();
    const service = SERVICE_MAP.find(([k]) => lower.includes(k))?.[1];
    const services = service ? [service] : [];

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Zapier retries and replays: one client per Meta lead id.
    if (leadId) {
      const { data: existing } = await supabase.from("clients").select("id").eq("meta_lead_id", leadId).limit(1).maybeSingle();
      if (existing) {
        console.log(`[meta] Duplicate lead ${leadId} → client ${existing.id}, skipped`);
        return json(200, { ok: true, skipped: "duplicate", existing_id: existing.id });
      }
    }

    const { data: source } = await supabase.from("lead_sources").select("id").eq("name", sourceName).eq("is_active", true).limit(1).maybeSingle();
    let { data: stage } = await supabase.from("pipeline_stages").select("id").eq("name", "Prospect").maybeSingle();
    if (!stage) {
      const { data: first } = await supabase.from("pipeline_stages").select("id").order("order_index", { ascending: true }).limit(1).single();
      stage = first;
    }

    const extras: Record<string, string> = {};
    for (const [k, v] of Object.entries(f)) {
      if (HANDLED.has(k.toLowerCase()) || k.startsWith("_")) continue;
      const s = str(v);
      if (s) extras[k] = s;
    }

    const attribution: Record<string, string> = { channel: isInstagram ? "Instagram Ads" : "Facebook Ads" };
    if (campaign) attribution.campaign = campaign;
    if (adSet)    attribution.ad_set   = adSet;
    if (adName)   attribution.ad       = adName;

    const leadFormData: Record<string, unknown> = {
      source_form: formName || "Meta lead form",
      ...(services.length && { services }),
      ...(budget && { budget }),
      ...(timeline && { timeline }),
      ...(ownHome && { own_home: ownHome }),
      ...extras,
      attribution,
    };

    const { data: client, error } = await supabase.from("clients").insert({
      first_name:        firstName || "Unknown",
      last_name:         lastName,
      email:             email || null,
      phone:             phoneRaw ? formatPhone(phoneRaw) : null,
      zip:               zip || null,
      city:              city || null,
      lead_source_id:    source?.id ?? null,
      pipeline_stage_id: stage?.id ?? null,
      status:            "prospect",
      scope_of_work:     services,
      meta_lead_id:      leadId || null,
      lead_form_data:    leadFormData,
    }).select("id").single();

    if (error) {
      console.error("[meta] Client insert error:", error.message, error.details);
      return json(500, { error: error.message });
    }
    const clientId = client.id;
    const displayName = [firstName, lastName].filter(Boolean).join(" ") || email || phoneRaw;

    const note: string[] = [`Came in from a ${sourceName} lead ad.`];
    if (adName)   note.push(`Ad: ${adName}`);
    if (adSet)    note.push(`Ad set: ${adSet}`);
    if (campaign) note.push(`Campaign: ${campaign}`);
    if (formName) note.push(`Form: ${formName}`);
    if (ownHome)  note.push(`Owns the home: ${ownHome}`);
    if (budget)   note.push(`Budget: ${budget}`);
    if (timeline) note.push(`When they want it built: ${timeline}`);
    for (const [k, v] of Object.entries(extras)) note.push(`${prettyLabel(k)}: ${v}`);

    const [n, a, b] = await Promise.all([
      supabase.from("client_notes").insert({ client_id: clientId, content: note.join("\n"), is_system_generated: true, action_type: "lead_received" }),
      supabase.from("activity_log").insert({ client_id: clientId, action_type: "lead_received", description: `Lead received from ${sourceName} ad${adName ? ` "${adName}"` : ""}` }),
      supabase.from("notifications").insert({
        type: "new_lead", title: `New ${sourceName} Lead`,
        message: `${displayName}${adName ? ` — ${adName}` : services.length ? ` — ${services[0]}` : ""}`,
        link: `/clients/${clientId}`, metadata: { source: "meta", client_id: clientId, ad: adName || null },
      }),
    ]);
    for (const r of [n, a, b]) if (r.error) console.error("[meta] side insert error:", r.error.message);

    console.log(`[meta] ✓ client ${clientId} from lead ${leadId} (ad: ${adName || "-"}, form: ${formName || "-"})`);
    return json(200, { ok: true, client_id: clientId });
  } catch (err) {
    console.error("[meta] Unhandled:", (err as Error).message);
    return json(500, { error: (err as Error).message });
  }
});

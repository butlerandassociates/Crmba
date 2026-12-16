// Reads the visit details the website adds to its forms (butler-website/src/lib/attribution.ts).
export interface LeadAttribution {
  channel: string;
  campaign?: string;
  keyword?: string;
  landing_page?: string;
}

export const ATTRIBUTION_KEYS = ["lead_channel", "lead_campaign", "lead_keyword", "lead_landing_page"];

// Public form input: keep it short, single-line and text only.
const clean = (v: unknown): string =>
  typeof v === "string" ? v.replace(/[\r\n\t]+/g, " ").trim().slice(0, 100) : "";

export function readAttribution(f: Record<string, unknown>): LeadAttribution | null {
  const channel = clean(f.lead_channel);
  if (!channel) return null;
  const out: LeadAttribution = { channel };
  const campaign = clean(f.lead_campaign);
  const keyword = clean(f.lead_keyword);
  const landing = clean(f.lead_landing_page);
  if (campaign) out.campaign = campaign;
  if (keyword) out.keyword = keyword;
  if (landing) out.landing_page = landing;
  return out;
}

/** The Lead Source names this channel may set; anything else (Bing, houzz.com, ...) stays "Website". */
const CHANNEL_SOURCES = new Set([
  "Google Ads", "Google", "Facebook", "Instagram", "Nextdoor", "Yelp", "Angi", "AI", "Email", "Direct",
  "BBB (Better Business Bureau)",
]);

export const leadSourceForChannel = (a: LeadAttribution | null): string | null =>
  a && CHANNEL_SOURCES.has(a.channel) ? a.channel : null;

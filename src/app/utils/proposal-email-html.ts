// Client proposal email (Jonathan's Dec 30 2026 design: Lato/Inter, black header, investment table, rep contact).
// One builder for both the real send and the Email Preview dialog so they can never drift apart.
// Email-safe: tables + inline styles, 600px, one column on phones.

export const PROPOSAL_LOGO_URL = "https://controller.butlerconstruction.co/ba-logo-gold.png";

export const FALLBACK_CONTACT = {
  name: "Jonathan Butler",
  title: "General Manager/Co-Owner",
  phone: "(938) 247-5186",
  email: "jonathan@butlerconstruction.co",
};

export type ProposalContact = { name: string; title?: string | null; phone?: string | null; email?: string | null };
export type ProposalReview = { reviewer_name: string; rating?: number | null; review_text: string };

// Preview iframe only (not the sent email): match the CRM's .thin-scroll style inside the iframe.
export function withThinScroll(html: string): string {
  const css = `<style>html{scrollbar-width:thin;scrollbar-color:rgba(0,0,0,.18) transparent}::-webkit-scrollbar{width:2px}::-webkit-scrollbar-track{background:transparent}::-webkit-scrollbar-thumb{background-color:rgba(0,0,0,.18);border-radius:2px}::-webkit-scrollbar-thumb:hover{background-color:rgba(0,0,0,.32)}</style>`;
  return html.replace("</head>", `${css}</head>`);
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const money = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(v || 0);

const telHref = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  return d.length === 10 ? `+1${d}` : d.length === 11 ? `+${d}` : d;
};

// Long Google reviews would turn the email into a wall of text; keep whole sentences up to ~180 chars.
export function shortReview(text: string, max = 180): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const sentences = t.match(/[^.!?]+[.!?]+/g) ?? [t];
  let out = "";
  for (const s of sentences) {
    if ((out + s).trim().length > max) break;
    out += s;
  }
  return (out.trim() || t.slice(0, max).replace(/\s+\S*$/, "") + "…");
}

// The admin-editable message usually starts with "Hi {name}," — the headline already greets them.
export function stripGreeting(message: string): string {
  return (message ?? "").replace(/^\s*(hi|hello|hey|dear)\b[^\n]*,?\s*\n+/i, "").trim();
}

export function contactFromRep(rep?: { first_name?: string | null; last_name?: string | null; phone?: string | null; email?: string | null } | null): ProposalContact {
  const name = `${rep?.first_name ?? ""} ${rep?.last_name ?? ""}`.trim();
  if (!name) return FALLBACK_CONTACT;
  if (rep?.email?.toLowerCase() === FALLBACK_CONTACT.email) return FALLBACK_CONTACT;
  return { name, phone: rep?.phone ?? null, email: rep?.email ?? null };
}

export function buildProposalEmailHtml(p: {
  clientFirstName: string;
  projectName: string;
  message: string;
  rows: { name: string; total: number }[];
  discount?: number;
  total: number;
  proposalUrl: string;
  pdfAttached: boolean;
  contact: ProposalContact;
  reviews: ProposalReview[];
}): string {
  const F = "Inter,'Helvetica Neue',Arial,sans-serif";
  const H = "Lato,'Helvetica Neue',Arial,sans-serif";
  const first = esc(p.clientFirstName.trim());
  const project = esc(p.projectName.trim() || "project");
  const itemsSum = p.rows.reduce((s, r) => s + (r.total || 0), 0);
  const discount = Math.max(0, p.discount ?? 0);
  // "Taxes and fees" = BAD/aggregate/disposal + PM labor + sales tax + CC fee — whatever makes the rows add up.
  const fees = Math.round((p.total - itemsSum + discount) * 100) / 100;

  const row = (label: string, value: string) => `<tr>
<td style="font-family:${F};font-size:15px;line-height:22px;color:#33332f;padding:13px 12px 13px 0;border-bottom:1px solid #e3e2de;">${label}</td>
<td align="right" style="font-family:${F};font-size:15px;line-height:22px;color:#161614;padding:13px 0;border-bottom:1px solid #e3e2de;white-space:nowrap;">${value}</td>
</tr>`;

  const paragraphs = stripGreeting(p.message)
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p style="margin:0 0 16px;font-family:${F};font-size:16px;line-height:26px;color:#33332f;">${esc(para).replace(/\n/g, "<br>")}</p>`)
    .join("");

  const c = p.contact;
  const contactLines = [
    `<strong style="font-family:${H};font-size:17px;font-weight:900;color:#161614;">${esc(c.name)}</strong>`,
    c.title ? esc(c.title) : "",
    c.phone ? `<a href="tel:${telHref(c.phone)}" style="color:#161614;">${esc(c.phone)}</a>` : "",
    c.email ? `<a href="mailto:${esc(c.email)}" style="color:#161614;">${esc(c.email)}</a>` : "",
  ].filter(Boolean).join("<br>");

  const reviewCards = p.reviews.slice(0, 2).map((r) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0 0 16px;"><tr><td class="card" bgcolor="#1c1c1a" style="background:#1c1c1a;border-radius:16px;padding:28px 30px;">
<p style="margin:0 0 12px;font-size:16px;line-height:20px;letter-spacing:2px;color:#c2a968;" aria-label="${r.rating ?? 5} out of 5 stars">${"&#9733;".repeat(Math.max(1, Math.min(5, r.rating ?? 5)))}</p>
<p style="margin:0 0 14px;font-family:${F};font-size:16px;line-height:26px;color:#ffffff;">&ldquo;${esc(shortReview(r.review_text))}&rdquo;</p>
<p style="margin:0;font-family:${F};font-size:14px;line-height:20px;font-weight:600;color:#c9c8c3;">${esc(r.reviewer_name)}</p>
</td></tr></table>`).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>Your proposal from Butler &amp; Associates Construction</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Lato:wght@700;900&display=swap" rel="stylesheet">
<style>
body{margin:0;padding:0;background:#efefed}
a{color:#161614}
@media(max-width:620px){
.wrap{padding:0!important}
.px{padding-left:24px!important;padding-right:24px!important}
.h1{font-size:34px!important;line-height:40px!important}
.card{padding:24px 22px!important}
.btn,.btn a{display:block!important;text-align:center!important}
.btnt{width:100%!important}
.co{font-size:12px!important;line-height:17px!important}
}
</style>
</head>
<body style="margin:0;padding:0;background:#efefed;">
<div style="display:none;max-height:0;overflow:hidden;">${first ? `${first}, your` : "Your"} ${project} proposal is ready to review. Valid for 30 days.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#efefed"><tr><td class="wrap" align="center" style="padding:32px 16px;">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:600px;background:#ffffff;">
<tr><td class="px" bgcolor="#0a0a0a" style="background:#0a0a0a;padding:22px 44px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="88" valign="middle"><img src="${PROPOSAL_LOGO_URL}" width="88" height="40" alt="B&amp;A" style="display:block;border:0;"></td>
<td class="co" align="right" valign="middle" style="font-family:${F};font-size:13px;line-height:18px;color:#ffffff;padding-left:20px;">Butler &amp; Associates Construction, Inc.</td>
</tr></table></td></tr>
<tr><td class="px" style="padding:48px 44px 0;">
<h1 class="h1" style="margin:0;font-family:${H};font-size:44px;line-height:50px;font-weight:900;letter-spacing:-0.6px;color:#161614;">${first ? `${first}, let&rsquo;s` : "Let&rsquo;s"} break&nbsp;ground.</h1>
</td></tr>
<tr><td class="px" style="padding:20px 44px 0;">
${paragraphs}
<table role="presentation" class="btnt" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;"><tr><td class="btn" bgcolor="#0a0a0a" style="background:#0a0a0a;border-radius:4px;"><a href="${esc(p.proposalUrl)}" style="display:inline-block;padding:16px 32px;font-family:${H};font-size:16px;line-height:20px;font-weight:700;color:#ffffff;text-decoration:none;">Review your proposal</a></td></tr></table>
<p style="margin:16px 0 0;font-family:${F};font-size:14px;line-height:22px;color:#55554f;">Valid for 30 days.${p.pdfAttached ? " A PDF copy is attached." : ""}</p>
</td></tr>
${p.rows.length ? `<tr><td class="px" style="padding:44px 44px 0;">
<h2 style="margin:0 0 8px;font-family:${H};font-size:20px;line-height:26px;font-weight:900;color:#161614;">Project investment</h2>
<table width="100%" cellpadding="0" cellspacing="0" border="0">
${p.rows.map((r) => row(esc(r.name), money(r.total))).join("\n")}
${discount > 0.004 ? row("Discount", `&minus;${money(discount)}`) : ""}
${Math.abs(fees) > 0.004 ? row("Taxes and fees", money(fees)) : ""}
<tr>
<td style="font-family:${H};font-size:17px;line-height:32px;font-weight:700;color:#161614;padding:18px 12px 18px 0;border-bottom:2px solid #161614;">Total</td>
<td align="right" style="font-family:${H};font-size:28px;line-height:32px;font-weight:900;color:#161614;padding:18px 0;border-bottom:2px solid #161614;white-space:nowrap;">${money(p.total)}</td>
</tr></table></td></tr>` : ""}
<tr><td class="px" style="padding:32px 44px 44px;">
<p style="margin:0 0 18px;font-family:${F};font-size:16px;line-height:26px;color:#33332f;">Questions about the scope or pricing? Call or email me directly.</p>
<p style="margin:0;font-family:${F};font-size:15px;line-height:24px;color:#33332f;">${contactLines}</p>
</td></tr>
${reviewCards ? `<tr><td class="px" bgcolor="#0a0a0a" style="background:#0a0a0a;padding:44px 44px 40px;">
<h2 style="margin:0 0 28px;font-family:${H};font-size:20px;line-height:26px;font-weight:900;color:#ffffff;">Word around the neighborhood</h2>
${reviewCards}
<p style="margin:28px 0 0;font-family:${F};font-size:14px;line-height:22px;color:#c9c8c3;">A Rated and BBB accredited, with 50+ five-star reviews across all major platforms.</p>
</td></tr>` : ""}
<tr><td class="px" align="center" bgcolor="#0a0a0a" style="background:#0a0a0a;text-align:center;padding:28px 44px;border-top:1px solid #3a3a37;font-family:${F};font-size:13px;line-height:21px;color:#c9c8c3;">
<strong style="color:#ffffff;font-weight:600;">Butler &amp; Associates Construction, Inc.</strong><br><a href="https://maps.google.com/?q=6275+University+Drive+NW+Suite+37-314+Huntsville+AL+35806" style="color:#c9c8c3;text-decoration:none;">6275 University Drive NW, Suite 37-314, Huntsville, AL 35806</a><br>Office: <a href="tel:+12566174691" style="color:#c9c8c3;">(256) 617-4691</a><br><a href="https://www.butlerconstruction.co" style="color:#c9c8c3;">www.butlerconstruction.co</a>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table>
</body></html>`;
}

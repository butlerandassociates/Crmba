// Client-facing proposal page (Jonathan's Dec 30 2026 design). Used by the public /p/:id page (prospects)
// and the client portal Proposals tab (active clients), so both always look the same.
// Data shape = get_public_proposal() (migration 148): line items, BAD/PM/tax/CC fee, sent_at, sales_rep, reviews.
import { useEffect, useMemo, useRef, useState } from "react";
import { qtyLabel } from "../../utils/qty-label";
import { warrantyAPI } from "../../api/warranty";
import type { WarrantySection } from "../../api/warranty";
import { contactFromRep, shortReview } from "../../utils/proposal-email-html";
import logo from "../../../assets/ba-logo-gold-transparent.png";

const money = (v: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }).format(v || 0);

const lineTotal = (i: any) =>
  Number(i.total_price ?? Number(i.quantity || 1) * Number(i.client_price || i.price_per_unit || 0)) || 0;

const tel = (phone: string) => {
  const d = phone.replace(/\D/g, "");
  return d.length === 10 ? `+1${d}` : `+${d}`;
};

// Which warranty group opens by default, by the proposal's categories.
const WARRANTY_MATCH: [RegExp, RegExp][] = [
  [/kitchen|fire|countertop|grill/i, /kitchen/i],
  [/turf|artificial|grass/i, /grass/i],
  [/pergola|pavilion/i, /pergola|pavilion/i],
  [/concrete|paver|wall|drain|edging|border|patio|driveway|walkway|stone|rock|step/i, /hardscap/i],
];

const CSS = `
.bap{--ink:#161614;--body:#33332f;--mut:#5c5c56;--line:#e3e2de;--black:#0a0a0a;--gold:#c2a968;background:#fff;color:var(--body);font:16px/1.65 Inter,'Helvetica Neue',Arial,sans-serif;color-scheme:light}
.bap *{box-sizing:border-box;min-width:0}
.bap h1,.bap h2,.bap h3,.bap .big,.bap summary,.bap button{font-family:Lato,'Helvetica Neue',Arial,sans-serif;color:var(--ink);font-weight:900}
.bap h1,.bap h2,.bap h3,.bap p,.bap dl,.bap dd{margin:0}.bap a{color:inherit;text-decoration:none}
.bap .w{max-width:1080px;margin:auto;padding-inline:clamp(24px,5vw,44px)}
.bap header{background:var(--black);color:#fff;font-size:13px}.bap header .w{display:flex;justify-content:space-between;align-items:center;gap:20px;padding-block:22px}.bap header img{display:block;height:40px;width:auto}.bap header span{text-align:right}
.bap .main{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:64px;padding-block:56px 72px;align-items:start}
.bap h1{font-size:clamp(34px,5vw,46px);line-height:1.12;letter-spacing:-.6px}
.bap .proj{font-size:18px;margin-top:12px}
.bap .for{margin-top:24px;font-size:15px;color:var(--mut)}.bap .for b{color:var(--ink);font-weight:600}
.bap h2{font-size:24px;line-height:1.25;margin-top:56px}
.bap .rest h2.q{margin-top:0}
.bap .trade{display:flex;justify-content:space-between;gap:16px;align-items:baseline;margin-top:20px;padding-bottom:14px;border-bottom:2px solid var(--ink)}.bap .trade h3{font-size:19px}.bap .trade b{font-weight:600;color:var(--ink);white-space:nowrap}
.bap .note{font-size:15px;line-height:1.6;padding:14px 0 0;color:var(--body);white-space:pre-wrap}
.bap dl div{padding:18px 0;border-bottom:1px solid var(--line)}.bap dt{font-weight:600;color:var(--ink);display:flex;justify-content:space-between;gap:16px}.bap dt span{white-space:nowrap;font-weight:600}.bap dd{font-size:15px;line-height:1.6;margin-top:4px}.bap dd.cn{color:#7a5f22;white-space:pre-wrap}
.bap aside{grid-column:2;grid-row:1/3;position:sticky;top:24px;background:#f7f7f5;border-radius:16px;padding:28px}
.bap aside h2{margin:0 0 8px;font-size:20px}
.bap .r{display:flex;justify-content:space-between;gap:16px;padding:12px 0;border-bottom:1px solid var(--line);font-size:15px;color:var(--ink)}.bap .r span:last-child{white-space:nowrap}
.bap .t{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:18px 0 20px}.bap .t span{font-weight:600;color:var(--ink)}.bap .big{font-size:30px;line-height:1.1;white-space:nowrap}
.bap button{font-size:16px;font-weight:700;min-height:52px;padding:0 24px;border-radius:4px;border:1px solid var(--black);background:var(--black);color:#fff;cursor:pointer;width:100%}
.bap button:disabled{opacity:.6;cursor:default}
.bap button.s{background:none;color:var(--ink);border-color:#bdbcb6;margin-top:10px}
.bap button:focus-visible,.bap summary:focus-visible,.bap textarea:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
.bap .fine{font-size:14px;line-height:1.55;color:var(--mut);margin-top:16px}
.bap .done{font-weight:600;color:var(--ink);font-size:15px;line-height:1.55}
.bap .lead{margin-top:14px;max-width:66ch}
.bap details{border-bottom:1px solid var(--line)}.bap details.first{margin-top:20px;border-top:1px solid var(--line)}
.bap summary{font-size:18px;padding:18px 34px 18px 0;cursor:pointer;list-style:none;position:relative}.bap summary::-webkit-details-marker{display:none}
.bap summary::after{content:"";position:absolute;right:8px;top:24px;width:9px;height:9px;border:solid var(--ink);border-width:0 2px 2px 0;transform:rotate(45deg)}.bap details[open] summary::after{top:29px;transform:rotate(225deg)}
.bap details dl div:last-child{border:0;padding-bottom:26px}.bap details dl div:first-child{padding-top:4px}
.bap .sig{margin-top:18px;font-size:15px}.bap .sig b{font:900 17px Lato,Arial,sans-serif;color:var(--ink)}
.bap .rev{background:var(--black);color:#fff;padding-block:56px 48px}.bap .rev h2{color:#fff;margin:0 0 24px}
.bap .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px}.bap .card{background:#1c1c1a;border-radius:16px;padding:28px 30px}.bap .stars{color:var(--gold);letter-spacing:2px;line-height:1.2;margin-bottom:12px}.bap .card b{display:block;font-weight:600;font-size:14px;color:#c9c8c3;margin-top:14px}.bap .rev .n{font-size:14px;color:#c9c8c3;margin-top:28px}
.bap footer{background:var(--black);color:#c9c8c3;text-align:center;font-size:13px;border-top:1px solid #3a3a37;padding:28px 24px}.bap footer b{color:#fff;font-weight:600}
.bap .bar{display:none}
.bap dialog{position:fixed;inset:0;margin:auto;height:fit-content;max-height:calc(100% - 32px);overflow:auto;scrollbar-width:thin;scrollbar-color:rgba(0,0,0,.18) transparent;border:0;border-radius:16px;padding:32px;width:min(460px,calc(100% - 32px));color:var(--body);background:#fff}.bap dialog::backdrop{background:rgba(10,10,10,.6)}.bap dialog h2{margin:0 0 10px}.bap dialog button{margin-top:20px}.bap dialog button.s{margin-top:10px}
.bap label{display:block;font-weight:600;font-size:14px;margin-top:18px;color:var(--ink)}.bap textarea{width:100%;margin-top:6px;padding:12px;font:16px/1.5 Inter,Arial,sans-serif;border:1px solid #bdbcb6;border-radius:4px;min-height:96px;color:var(--ink);background:#fff}
.bap .err{color:#b42318;font-size:14px;margin-top:12px}
@media(max-width:900px){
.bap .main{grid-template-columns:minmax(0,1fr);gap:0;padding-block:40px 56px}.bap aside{grid-area:auto;position:static;margin-top:36px;padding:24px 22px}.bap h2{margin-top:44px}.bap .rest h2.q{margin-top:44px}
.bap .bar{display:flex;position:sticky;bottom:0;background:#fff;border-top:1px solid var(--line);padding:12px 24px;align-items:center;justify-content:space-between;gap:16px;z-index:5}.bap .bar div{font-size:13px;line-height:1.3;color:var(--mut)}.bap .bar .big{font-size:22px;display:block}.bap .bar button{width:auto;min-height:48px}
.bap header{font-size:12px}.bap .card{padding:24px 22px}
}`;

export type ProposalPageProps = {
  data: any;
  /** Portal: the portal draws its own chrome, so skip the black header and footer. */
  embedded?: boolean;
  status: "accepted" | "declined" | null;
  onAccept: () => Promise<{ ok: boolean; error?: string }>;
  onDecline: (reason: string) => Promise<{ ok: boolean; error?: string }>;
};

export function ProposalPage({ data, embedded, status, onAccept, onDecline }: ProposalPageProps) {
  const [warranty, setWarranty] = useState<WarrantySection[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [why, setWhy] = useState("");
  const yesRef = useRef<HTMLDialogElement>(null);
  const noRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    warrantyAPI.getAll().then(({ sections }) => setWarranty(sections)).catch(() => {});
  }, []);

  useEffect(() => {
    if (embedded) return;
    const prev = document.title;
    document.title = "Your proposal | Butler & Associates Construction";
    return () => { document.title = prev; };
  }, [embedded]);

  const client = data?.client ?? {};
  const items: any[] = data?.line_items ?? [];

  const groups = useMemo(() => {
    const map = new Map<string, any[]>();
    const loose: any[] = [];
    for (const it of items) {
      if (it.category) { if (!map.has(it.category)) map.set(it.category, []); map.get(it.category)!.push(it); }
      else loose.push(it);
    }
    const out = [...map.entries()].map(([name, list]) => ({ name, list, total: list.reduce((s, i) => s + lineTotal(i), 0) }));
    for (const it of loose) out.push({ name: it.product_name ?? it.name ?? "Item", list: [it], total: lineTotal(it) });
    return out;
  }, [items]);

  const subtotal = Number(data?.subtotal ?? groups.reduce((s, g) => s + g.total, 0));
  const discount = Number(data?.discount_amount ?? 0);
  const total = subtotal + Number(data?.bad_amount ?? 0) + Number(data?.pm_labor_amount ?? 0)
    + Number(data?.tax_amount ?? 0) - discount + Number(data?.stripe_fee_amount ?? 0);
  const itemsSum = groups.reduce((s, g) => s + g.total, 0);
  const fees = Math.round((total - itemsSum + discount) * 100) / 100;

  const validThrough = data?.sent_at
    ? new Date(new Date(data.sent_at).getTime() + 30 * 86400000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
    : null;

  const contact = contactFromRep(data?.sales_rep);
  const reviews: any[] = (data?.reviews ?? []).slice(0, 2);
  const firstName = (client.first_name ?? "").trim();
  const lastInitial = (client.last_name ?? "").trim().charAt(0);
  const addr = [client.address, client.city, client.state].filter(Boolean).join(", ");

  const openSection = useMemo(() => {
    // Open the warranty group covering the biggest share of the proposal's dollars, not just the first match.
    let best: { id?: string; amt: number } = { id: undefined, amt: 0 };
    for (const [catRe, secRe] of WARRANTY_MATCH) {
      const amt = groups.filter((g) => catRe.test(g.name)).reduce((s, g) => s + g.total, 0);
      const sec = warranty.find((w) => secRe.test(w.title));
      if (sec && amt > best.amt) best = { id: sec.id, amt };
    }
    return best.id ?? warranty[0]?.id;
  }, [groups, warranty]);

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>, dlg: HTMLDialogElement | null) => {
    setBusy(true); setError("");
    const r = await fn().catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
    setBusy(false);
    if (r.ok) dlg?.close();
    else setError(r.error || "Something went wrong. Please try again or call us at (256) 617-4691.");
  };

  const actionable = !status && ["sent", "opened", "draft"].includes(String(data?.status ?? "sent"));

  return (
    <div className="bap">
      <style>{CSS}</style>
      <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Lato:wght@700;900&display=swap" rel="stylesheet" />
      {!embedded && (
        <header><div className="w"><img src={logo} alt="B&A" /><span>Butler &amp; Associates Construction, Inc.</span></div></header>
      )}

      <div className="w main">
        <div className="intro">
          <h1>{firstName ? <>{firstName}, here&rsquo;s the&nbsp;plan.</> : <>Here&rsquo;s the&nbsp;plan.</>}</h1>
          {data?.title && <p className="proj">{data.title}</p>}
          {data?.description && <p className="lead">{data.description}</p>}
          <p className="for">
            Prepared for <b>{[firstName, lastInitial ? `${lastInitial}.` : ""].filter(Boolean).join(" ") || "you"}</b>
            {addr && <><br />{addr}</>}
            {client.phone && <><br />{client.phone}</>}
            {client.email && <><br />{client.email}</>}
          </p>

          <h2>Scope of work</h2>
          {groups.map((g) => (
            <div key={g.name}>
              <div className="trade"><h3>{g.name}</h3><b>{money(g.total)}</b></div>
              {data?.category_notes?.[g.name]?.trim() && <p className="note">{data.category_notes[g.name]}</p>}
              <dl>
                {g.list.map((it: any) => {
                  const q = qtyLabel(it);
                  const named = (it.product_name ?? it.name ?? "") as string;
                  const showName = g.list.length > 1 || named !== g.name;
                  if (!showName && !it.description && !it.client_note?.trim() && !q) return null;
                  return (
                    <div key={it.id ?? named}>
                      {showName && <dt>{named}{q && <span>{q}</span>}</dt>}
                      {it.description && <dd>{it.description}</dd>}
                      {it.client_note?.trim() && <dd className="cn">{it.client_note}</dd>}
                    </div>
                  );
                })}
              </dl>
            </div>
          ))}
        </div>

        <aside aria-label="Project investment">
          <h2>Project investment</h2>
          {groups.map((g) => <div className="r" key={g.name}><span>{g.name}</span><span>{money(g.total)}</span></div>)}
          {discount > 0.004 && <div className="r"><span>Discount</span><span>&minus;{money(discount)}</span></div>}
          {Math.abs(fees) > 0.004 && <div className="r"><span>Taxes and fees</span><span>{money(fees)}</span></div>}
          <div className="t"><span>Total</span><span className="big">{money(total)}</span></div>
          {actionable ? (
            <div>
              <button type="button" onClick={() => yesRef.current?.showModal()}>Accept proposal</button>
              <button type="button" className="s" onClick={() => noRef.current?.showModal()}>Decline</button>
              <p className="fine">{validThrough ? `Valid through ${validThrough}. ` : "Valid for 30 days. "}Once you accept, we&rsquo;ll contact you to go over next steps.</p>
            </div>
          ) : (
            <p className="done" role="status">
              {status === "accepted" || data?.status === "accepted" ? "Proposal accepted. We’ll contact you to go over next steps."
                : status === "declined" || data?.status === "declined" ? "Proposal declined. Thank you for letting us know."
                : "This proposal is no longer open. Please contact us with any questions."}
            </p>
          )}
        </aside>

        <div className="rest">
          <h2 className="q">Questions?</h2>
          <p className="lead">Call or email me directly.</p>
          <p className="sig">
            <b>{contact.name}</b>
            {contact.title && <><br />{contact.title}</>}
            {contact.phone && <><br /><a href={`tel:${tel(contact.phone)}`}>{contact.phone}</a></>}
            {contact.email && <><br /><a href={`mailto:${contact.email}`}>{contact.email}</a></>}
          </p>

          {warranty.length > 0 && (
            <>
              <h2>Warranty coverage</h2>
              <p className="lead">Butler &amp; Associates Construction, Inc. warrants all labor and craftsmanship for the periods specified below, measured from the project completion date. This warranty applies exclusively to workmanship. Material defects are addressed solely through manufacturer warranties.</p>
              {warranty.map((s, i) => (
                <details key={s.id} className={i === 0 ? "first" : undefined} open={s.id === openSection}>
                  <summary>{s.title}</summary>
                  <dl>
                    {s.items.map((w) => (
                      <div key={w.id}><dt>{w.scope_item}</dt><dd>{w.labor_text?.trim()}{/[.!?]$/.test(w.labor_text?.trim() ?? "") ? "" : "."}</dd></div>
                    ))}
                  </dl>
                </details>
              ))}
            </>
          )}
        </div>
      </div>

      {reviews.length > 0 && (
        <section className="rev"><div className="w">
          <h2>Word around the neighborhood</h2>
          <div className="cards">
            {reviews.map((r, i) => (
              <div className="card" key={i}>
                <p className="stars" aria-label={`${r.rating ?? 5} out of 5 stars`}>{"★".repeat(Math.max(1, Math.min(5, r.rating ?? 5)))}</p>
                <p>&ldquo;{shortReview(r.review_text)}&rdquo;</p>
                <b>{r.reviewer_name}</b>
              </div>
            ))}
          </div>
          <p className="n">A Rated and BBB accredited, with 50+ five-star reviews across all major platforms.</p>
        </div></section>
      )}

      {!embedded && (
        <footer>
          <b>Butler &amp; Associates Construction, Inc.</b><br />6275 University Drive NW, Suite 37-314, Huntsville, AL 35806<br />
          Office: <a href="tel:+12566174691">(256) 617-4691</a> | <a href="mailto:info@butlerconstruction.co">info@butlerconstruction.co</a><br />
          <a href="https://www.butlerconstruction.co">www.butlerconstruction.co</a>
        </footer>
      )}

      {actionable && (
        <div className="bar"><div>Total<span className="big">{money(total)}</span></div><button type="button" onClick={() => yesRef.current?.showModal()}>Accept proposal</button></div>
      )}

      <dialog ref={yesRef} aria-labelledby="bap-yh">
        <h2 id="bap-yh">Accept this proposal?</h2>
        <p>{data?.title ? `${data.title}, total ${money(total)}. ` : `Total ${money(total)}. `}We&rsquo;ll be notified right away and will contact you to go over next steps.</p>
        {error && <p className="err">{error}</p>}
        <button type="button" disabled={busy} onClick={() => run(onAccept, yesRef.current)}>{busy ? "Accepting…" : "Yes, accept proposal"}</button>
        <button type="button" className="s" disabled={busy} onClick={() => { setError(""); yesRef.current?.close(); }}>Go back</button>
      </dialog>

      <dialog ref={noRef} aria-labelledby="bap-nh">
        <h2 id="bap-nh">Decline this proposal?</h2>
        <p>If something isn&rsquo;t right, tell us. We may be able to adjust it.</p>
        <label htmlFor="bap-why">What would you change? (optional)</label>
        <textarea id="bap-why" value={why} onChange={(e) => setWhy(e.target.value)} />
        {error && <p className="err">{error}</p>}
        <button type="button" disabled={busy} onClick={() => run(() => onDecline(why.trim()), noRef.current)}>{busy ? "Declining…" : "Decline proposal"}</button>
        <button type="button" className="s" disabled={busy} onClick={() => { setError(""); noRef.current?.close(); }}>Go back</button>
      </dialog>
    </div>
  );
}

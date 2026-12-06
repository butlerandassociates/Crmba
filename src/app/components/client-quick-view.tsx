import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ExternalLink } from "lucide-react";
import { Button } from "./ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { supabase } from "@/lib/supabase";
import { clientRecipientEmails } from "@/app/utils/client-emails";

// Client quick view: open the full client page, or jump straight to a proposal. First built inside the Pipeline board
// (Jonathan, Nov 2026); shared with the Installation Map's "View client profile" (Jonathan, Dec 6 2026: "Yes").

const clientDisplayName = (c: any) =>
  `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || c.company || c.email || "—";
const money0 = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
const dateOnly = (d: string) => new Date(d.includes("T") ? d : `${d}T00:00:00`);
const shortDate = (d?: string | null) => (d ? dateOnly(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "TBD");

type Props = {
  /** a row from clientsAPI.getAll(); null closes the dialog */
  client: any | null;
  onClose: () => void;
  /** the client's non-voided proposals; loaded here when not given */
  proposals?: any[];
  /** e.g. "12 days" in the current stage */
  daysInStage?: string;
};

export function ClientQuickView({ client, onClose, proposals, daysInStage }: Props) {
  const [loaded, setLoaded] = useState<any[]>([]);

  useEffect(() => {
    if (!client || proposals) return;
    let live = true;
    setLoaded([]);
    supabase.from("estimates").select("id, client_id, title, status, total, sent_at, created_at")
      .eq("client_id", client.id).neq("status", "voided").order("created_at", { ascending: false })
      .then(({ data }) => { if (live) setLoaded(data ?? []); });
    return () => { live = false; };
  }, [client?.id, proposals]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = proposals ?? loaded;
  const stage = client ? (client.status ?? "").charAt(0).toUpperCase() + (client.status ?? "").slice(1) : "";

  return (
    <Dialog open={!!client} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-xl">
        {client && (() => {
          const recipients = clientRecipientEmails(client);
          const address = [client.address, [client.city, client.state].filter(Boolean).join(", "), client.zip].filter(Boolean).join(" · ");
          return (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-start justify-between gap-3 pr-8">
                  <div className="min-w-0">
                    <DialogTitle className="break-words">{clientDisplayName(client)}</DialogTitle>
                    <DialogDescription className="mt-1">
                      {[stage, daysInStage && `${daysInStage} in stage`, client.lead_source?.name && `Lead source: ${client.lead_source.name}`].filter(Boolean).join(" · ")}
                    </DialogDescription>
                  </div>
                  <Button asChild size="sm" className="shrink-0">
                    <Link to={`/clients/${client.id}`} onClick={onClose} className="no-underline">
                      <ExternalLink className="mr-1.5 h-4 w-4" />
                      Open client page
                    </Link>
                  </Button>
                </div>
              </DialogHeader>
              <DialogBody className="space-y-5">
                <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">Phone</dt>
                    <dd className="break-words">{client.phone || "—"}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-muted-foreground">Email</dt>
                    <dd className="break-all">{recipients.length ? recipients.join(", ") : "—"}</dd>
                  </div>
                  <div className="min-w-0 sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Address</dt>
                    <dd className="break-words">{address || "—"}</dd>
                  </div>
                </dl>

                {/* Project overview (Jonathan, Nov 7 2026): projected GP, assigned foreman, start - end date. Only once a project exists. */}
                {(client.projects?.length ?? 0) > 0 && (
                  <div>
                    <p className="mb-2 text-xs text-muted-foreground">Project</p>
                    <dl className="grid grid-cols-1 gap-x-4 gap-y-3 text-sm sm:grid-cols-2">
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Projected GP</dt>
                        <dd className="break-words">
                          {client.project_gross_profit != null ? money0(client.project_gross_profit) : "—"}
                          {client.project_gross_profit != null && client.project_profit_margin != null && (
                            <span className="text-muted-foreground"> ({Number(client.project_profit_margin).toFixed(1)}%)</span>
                          )}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Crew foreman</dt>
                        <dd className="break-words">{client.foremanName || "Not assigned"}</dd>
                      </div>
                      <div className="min-w-0 sm:col-span-2">
                        <dt className="text-xs text-muted-foreground">Start – end date</dt>
                        <dd className="break-words">
                          {client.project_start_date || client.project_end_date
                            ? `${shortDate(client.project_start_date)} – ${shortDate(client.project_end_date)}`
                            : "Not scheduled"}
                        </dd>
                      </div>
                    </dl>
                  </div>
                )}

                <div>
                  <p className="mb-2 text-xs text-muted-foreground">Proposals</p>
                  {list.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No proposals yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {list.map((p) => (
                        <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                          <div className="min-w-0">
                            <p className="break-words text-sm font-medium">{p.title || "Proposal"}</p>
                            <p className="text-xs text-muted-foreground">
                              {money0(p.total ?? 0)} · {String(p.status ?? "").charAt(0).toUpperCase() + String(p.status ?? "").slice(1)}
                              {p.sent_at ? ` · ${new Date(p.sent_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}
                            </p>
                          </div>
                          <div className="flex shrink-0 gap-2">
                            {["sent", "opened", "accepted", "declined"].includes(p.status) && (
                              <Button asChild variant="outline" size="sm">
                                <a href={`/p/${p.id}`} target="_blank" rel="noreferrer" className="no-underline">View</a>
                              </Button>
                            )}
                            <Button asChild variant="outline" size="sm">
                              <Link to={`/proposals/${p.id}`} onClick={onClose} className="no-underline">Edit proposal</Link>
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button asChild variant="outline" size="sm">
                      <Link to={`/clients/${client.id}/create-proposal`} onClick={onClose} className="no-underline">New proposal</Link>
                    </Button>
                    {(client.projects?.length ?? 0) > 0 && (
                      <Button asChild variant="outline" size="sm">
                        <Link to={`/clients/${client.id}#site-photos`} onClick={onClose} className="no-underline">Job site photos</Link>
                      </Button>
                    )}
                  </div>
                </div>
              </DialogBody>
            </>
          );
        })()}
      </DialogContent>
    </Dialog>
  );
}

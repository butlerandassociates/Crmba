import { useState, useEffect } from "react";
import { Card, CardContent } from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { Badge } from "../../components/ui/badge";
import { Sheet, SheetContent } from "../../components/ui/sheet";
import {
  Dialog, DialogContent,
} from "../../components/ui/dialog";
import { ClipboardCheck, ArrowLeft, Download, Loader2, Eye } from "lucide-react";
import type { PortalProposal } from "../api/portal";
import { portalAction } from "../api/portal";
import { supabase } from "@/lib/supabase";
import { ProposalPage } from "../../components/proposal-page/ProposalPage";

interface Props {
  proposals: PortalProposal[];
  token: string;
  onActionComplete?: () => void;
  // The client landed here straight from the proposal email's "View Proposal" button: if exactly one proposal is
  // waiting, open it right away so the view is recorded ("Client opened proposal") instead of only "portal opened".
  autoOpenSingle?: boolean;
  onAutoOpenHandled?: () => void;
}

export function PortalProposals({ proposals, token, onActionComplete, autoOpenSingle, onAutoOpenHandled }: Props) {
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [localStatuses, setLocalStatuses] = useState<Record<string, "accepted" | "declined">>({});
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);

  useEffect(() => {
    if (!autoOpenSingle) return;
    const waiting = proposals.filter((p) => p.status === "sent");
    if (waiting.length === 1) setViewingId(waiting[0].id);
    onAutoOpenHandled?.();
  }, []);

  useEffect(() => {
    if (!viewingId) return;
    const proposal = proposals.find(p => p.id === viewingId);
    if (proposal?.status === "sent") {
      portalAction(token, "proposal_opened", viewingId).catch(() => {});
    }
  }, [viewingId]);

  // Appends a version param so a regenerated PDF at the same storage path is never
  // served from a browser's stale cache of the old file at that same URL.
  const bustCache = (proposal: PortalProposal) =>
    `${proposal.pdf_url}?v=${encodeURIComponent(proposal.updated_at ?? "")}`;

  const handleDownloadPdf = async (proposal: PortalProposal) => {
    if (!proposal.pdf_url) return;
    setDownloadingPdfId(proposal.id);
    const bustedUrl = bustCache(proposal);
    try {
      const res = await fetch(bustedUrl);
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Proposal-${proposal.title.replace(/[^a-z0-9]/gi, "-")}.pdf`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch {
      window.open(bustedUrl, "_blank");
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const fmt = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0 }).format(v);
  const fmtDate = (s: string | null) => s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";

  // Full proposal data (line items, BAD/PM/tax/fees, sales rep, reviews) comes from the same RPC the public
  // page uses, so the portal shows exactly what the /p/ link shows.
  const [pageData, setPageData] = useState<any>(null);
  useEffect(() => {
    if (!viewingId) return;
    let live = true;
    supabase.rpc("get_public_proposal", { p_id: viewingId }).then(({ data }) => { if (live && data) setPageData(data); });
    return () => { live = false; };
  }, [viewingId]);

  const respondInPortal = async (id: string, action: "accept" | "decline", reason?: string) => {
    const result = await portalAction(token, action === "accept" ? "proposal_accept" : "proposal_decline", id, action === "decline" ? (reason ?? "") : undefined);
    if (!result.success) return { ok: false, error: result.error ?? "We couldn't save that. Please try again." };
    setLocalStatuses(prev => ({ ...prev, [id]: action === "accept" ? "accepted" : "declined" }));
    onActionComplete?.();
    return { ok: true };
  };

  const viewingProposal = viewingId ? proposals.find(p => p.id === viewingId) ?? null : null;

  if (proposals.length === 0) {
    return (
      <div className="rounded-lg border border-dashed bg-gray-50 py-14 text-center">
        <ClipboardCheck className="h-10 w-10 mx-auto mb-3 text-gray-300" />
        <p className="text-sm font-semibold text-gray-700">No proposals yet</p>
        <p className="text-xs text-gray-500 mt-1">Your project proposal will appear here once it has been sent by your contractor.</p>
      </div>
    );
  }

  return (
    <>
      {/* Compact list */}
      <div className="space-y-4">
        {proposals.map(proposal => {
          const effectiveStatus = localStatuses[proposal.id] ?? proposal.status;
          const isPending = effectiveStatus === "sent" || effectiveStatus === "opened";
          const isAccepted = effectiveStatus === "accepted";
          const badgeClass = isAccepted
            ? "border-green-600 text-green-600"
            : effectiveStatus === "declined" ? "border-red-500 text-red-500"
            : "border-orange-600 text-orange-600";
          const badgeLabel = isAccepted ? "ACCEPTED"
            : effectiveStatus === "declined" ? "DECLINED"
            : "AWAITING ACCEPTANCE";

          return (
            <Card key={proposal.id}>
              <CardContent className="p-4 lg:p-6 space-y-2">
                {/* Row 1: badge left, date right (no prefix) */}
                <div className="flex items-center justify-between gap-2">
                  <Badge variant="outline" className={`${badgeClass} text-xs font-bold`}>{badgeLabel}</Badge>
                  <span className="text-xs text-gray-400">
                    {fmtDate(isAccepted && proposal.accepted_at ? proposal.accepted_at : proposal.sent_at ?? null)}
                  </span>
                </div>
                {/* Row 2: title full width */}
                <div className="font-bold text-base break-words" style={{ fontFamily: "Lato, sans-serif" }}>{proposal.title}</div>
                {/* Row 3: accepted text */}
                {isAccepted && proposal.accepted_at && (
                  <p className="text-xs text-green-700">✓ Accepted on {fmtDate(proposal.accepted_at)}</p>
                )}
                {/* Row 4: price + button on right */}
                <div className="flex items-center justify-end gap-3 pt-1">
                  <div className={`text-lg font-black ${isAccepted ? "text-green-600" : "text-gray-900"}`} style={{ fontFamily: "Lato, sans-serif" }}>
                    {fmt(proposal.total)}
                  </div>
                  {isPending ? (
                    <Button
                      className="bg-orange-600 hover:bg-orange-700 text-white whitespace-nowrap"
                      onClick={() => setViewingId(proposal.id)}
                    >
                      Review
                    </Button>
                  ) : (
                    <Button variant="outline" onClick={() => setViewingId(proposal.id)}>
                      View
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Detail sheet */}
      <Sheet open={!!viewingProposal} onOpenChange={open => { if (!open) setViewingId(null); }}>
        <SheetContent side="right" className="w-full sm:max-w-3xl p-0 flex flex-col overflow-hidden">
          {viewingProposal && (() => {
            const effectiveStatus = localStatuses[viewingProposal.id] ?? viewingProposal.status;
            const isAccepted = effectiveStatus === "accepted";
            const badgeClass = isAccepted ? "border-green-600 text-green-600"
              : effectiveStatus === "declined" ? "border-red-500 text-red-500"
              : "border-orange-600 text-orange-600";
            const badgeLabel = isAccepted ? "ACCEPTED"
              : effectiveStatus === "declined" ? "DECLINED"
              : "AWAITING ACCEPTANCE";

            return (
              <>
                {/* Fixed Header */}
                <div className="border-b bg-white flex-shrink-0">
                  <div className="p-4 lg:p-6">
                    {/* Back button only (pr-12 avoids Sheet X overlap) */}
                    <div className="pr-12 mb-3">
                      <button onClick={() => setViewingId(null)} className="flex items-center gap-2 text-gray-600 hover:text-gray-900">
                        <ArrowLeft className="h-4 w-4" />
                        <span className="text-sm font-semibold">Back to Proposals</span>
                      </button>
                    </div>
                    {/* Badge + date */}
                    <div className="flex items-center justify-between mb-1">
                      <Badge variant="outline" className={`${badgeClass} font-bold`}>{badgeLabel}</Badge>
                      <span className="text-sm text-gray-500">
                        {fmtDate(isAccepted && viewingProposal.accepted_at ? viewingProposal.accepted_at : viewingProposal.sent_at ?? null)}
                      </span>
                    </div>
                    {/* Title full width */}
                    <h1 className="text-xl lg:text-2xl font-black break-words mb-3" style={{ fontFamily: "Lato, sans-serif" }}>{viewingProposal.title}</h1>
                    {/* PDF buttons below title — right-aligned */}
                    {viewingProposal.pdf_url && (
                      <div className="flex items-center justify-end gap-2">
                        <Button variant="outline" size="sm" onClick={() => setPreviewId(viewingProposal.id)}>
                          <Eye className="h-3.5 w-3.5 mr-1.5" />Preview
                        </Button>
                        <Button variant="outline" size="sm" disabled={downloadingPdfId === viewingProposal.id} onClick={() => handleDownloadPdf(viewingProposal)}>
                          {downloadingPdfId === viewingProposal.id ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" /> : <Download className="h-3.5 w-3.5 mr-1.5" />}
                          Download
                        </Button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Scrollable body — same page as the public proposal link (Jonathan's Dec 30 2026 design) */}
                <div className="flex-1 overflow-y-auto thin-scroll">
                  {pageData?.id === viewingProposal.id ? (
                    <ProposalPage
                      embedded
                      data={pageData}
                      status={effectiveStatus === "accepted" ? "accepted" : effectiveStatus === "declined" ? "declined" : null}
                      onAccept={() => respondInPortal(viewingProposal.id, "accept")}
                      onDecline={(reason) => respondInPortal(viewingProposal.id, "decline", reason)}
                    />
                  ) : (
                    <div className="flex items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-gray-400" /></div>
                  )}
                </div>
              </>
            );
          })()}
        </SheetContent>
      </Sheet>

      {/* Accept modal — signature */}

      {/* PDF Preview modal */}
      {(() => {
        const pp = previewId ? proposals.find(p => p.id === previewId) ?? null : null;
        return (
          <Dialog open={!!pp} onOpenChange={open => { if (!open) setPreviewId(null); }}>
            <DialogContent className="w-[96vw] max-w-4xl p-0 flex flex-col gap-0" style={{ height: "84vh" }}>
              <div className="flex items-center justify-between px-4 py-3 border-b flex-shrink-0 pr-14">
                <span className="font-bold text-sm truncate pr-4" style={{ fontFamily: "Lato, sans-serif" }}>{pp?.title}</span>
                {pp?.pdf_url && (
                  <Button variant="outline" size="sm" className="flex-shrink-0" disabled={downloadingPdfId === pp.id} onClick={() => pp && handleDownloadPdf(pp)}>
                    {downloadingPdfId === pp.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                    <span className="ml-1.5 hidden sm:inline">Download</span>
                  </Button>
                )}
              </div>
              {/* Desktop: iframe */}
              <div className="flex-1 overflow-x-hidden overflow-y-auto thin-scroll">
                {pp?.pdf_url && <iframe src={`${bustCache(pp)}#toolbar=0&view=FitH`} className="w-full h-full border-0" title="PDF Preview" />}
              </div>
            </DialogContent>
          </Dialog>
        );
      })()}

      {/* Decline modal */}
    </>
  );
}

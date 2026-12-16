import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Check, ChevronLeft, ChevronRight, Loader2, Phone, PhoneCall, PlayCircle, RotateCcw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import { Input } from "./ui/input";
import { callReviewsAPI, type CallReview } from "../api/call-reviews";

const PAGE_SIZE = 25;

const callLength = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`);
const callTime = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** One row per phone number: several short calls from the same person are handled together. */
function groupByPhone(calls: CallReview[]) {
  const groups = new Map<string, CallReview[]>();
  for (const c of calls) {
    const key = c.phone_digits || c.id;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.values()];
}

export function CallsToReview({ calls, reload }: { calls: CallReview[]; reload: () => Promise<void> }) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<"pending" | "dismissed">("pending");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);

  const counts = useMemo(() => ({
    pending: groupByPhone(calls.filter((c) => c.status === "pending")).length,
    dismissed: groupByPhone(calls.filter((c) => c.status === "dismissed")).length,
  }), [calls]);

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return groupByPhone(calls.filter((c) => c.status === tab)).filter((g) =>
      !q ||
      g.some((c) => [c.caller_name, c.city, c.state, c.lead_source?.name].some((v) => (v ?? "").toLowerCase().includes(q))) ||
      (digits.length >= 3 && g[0].phone_digits.includes(digits)));
  }, [calls, tab, search]);

  const totalPages = Math.max(1, Math.ceil(groups.length / PAGE_SIZE));
  const current = Math.min(page, totalPages - 1);
  const visible = groups.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);

  const run = async (group: CallReview[], work: () => Promise<void>) => {
    if (busyId) return;
    setBusyId(group[0].id);
    try {
      await work();
    } catch (e: any) {
      toast.error(e.message || "Something went wrong. Please try again.");
    } finally {
      await reload();
      setBusyId(null);
    }
  };

  const move = (g: CallReview[]) => run(g, async () => {
    const clientId = await callReviewsAPI.moveToProspects(g[0].id);
    toast.success("Moved to Prospects.", { action: { label: "Open client", onClick: () => navigate(`/clients/${clientId}`) } });
  });

  const mark = (g: CallReview[], status: "pending" | "dismissed") => run(g, async () => {
    await callReviewsAPI.setStatus(g.map((c) => c.id), status);
    toast.success(status === "dismissed" ? "Marked as not a lead." : "Back in the review list.");
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-1" role="tablist" aria-label="Calls">
          {([["pending", "To review"], ["dismissed", "Not a lead"]] as const).map(([key, label]) => (
            <Button key={key} type="button" role="tab" aria-selected={tab === key} size="sm" variant={tab === key ? "secondary" : "ghost"}
              onClick={() => { setTab(key); setPage(0); }}>
              {label} ({counts[key]})
            </Button>
          ))}
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search name, phone, or city..." value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} className="pl-9" />
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          {visible.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center text-muted-foreground">
              <PhoneCall className="h-10 w-10 mb-3 opacity-20" />
              <p className="text-sm font-medium">{search ? "No calls match your search" : tab === "pending" ? "No calls to review" : "Nothing marked as not a lead"}</p>
              <p className="text-xs mt-1">{search ? "Try a different name or number." : tab === "pending" ? "Short calls will show up here instead of in Prospects." : "Calls you mark as not a lead are kept here."}</p>
            </div>
          ) : (
            <ul className="divide-y">
              {visible.map((g) => {
                const c = g[0];
                const busy = busyId === c.id;
                const place = [c.city, c.state].filter(Boolean).join(", ");
                return (
                  <li key={c.id} className="flex flex-col gap-3 px-4 py-3 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold break-words">{c.caller_name || "Unknown caller"}</span>
                        {c.lead_source?.name && <Badge variant="outline" className="text-xs">{c.lead_source.name}</Badge>}
                        {g.length > 1 && <Badge variant="secondary" className="text-xs">{g.length} calls</Badge>}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <a href={`tel:${c.phone_digits || c.caller_phone}`} className="inline-flex items-center gap-1 no-underline hover:text-foreground">
                          <Phone className="h-3 w-3" />{c.caller_phone}
                        </a>
                        <span>{callTime(c.called_at)} CT</span>
                        <span>{callLength(c.duration_seconds)} call</span>
                        {place && <span>{place}</span>}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 md:shrink-0">
                      {c.recording_url && /^https:\/\//.test(c.recording_url) && (
                        <Button variant="ghost" size="sm" asChild>
                          <a href={c.recording_url} target="_blank" rel="noopener noreferrer" className="no-underline"><PlayCircle className="h-4 w-4" /> Listen</a>
                        </Button>
                      )}
                      <Button variant="outline" size="sm" className="min-w-[112px]" disabled={!!busyId} onClick={() => mark(g, tab === "pending" ? "dismissed" : "pending")}>
                        {tab === "pending" ? <><X className="h-4 w-4" /> Not a lead</> : <><RotateCcw className="h-4 w-4" /> Put back</>}
                      </Button>
                      <Button size="sm" className="min-w-[160px]" disabled={!!busyId} onClick={() => move(g)}>
                        <span className="flex items-center gap-2">
                          {busy ? <><Loader2 className="h-4 w-4 animate-spin" /> Working...</> : <><Check className="h-4 w-4" /> Move to Prospects</>}
                        </span>
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {totalPages > 1 && (
            <div className="flex items-center justify-between border-t px-4 py-2 text-xs text-muted-foreground">
              <span>Page {current + 1} of {totalPages} · {groups.length} callers</span>
              <div className="flex gap-1">
                <Button variant="outline" size="icon" className="h-7 w-7" aria-label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft className="h-4 w-4" /></Button>
                <Button variant="outline" size="icon" className="h-7 w-7" aria-label="Next page" disabled={current >= totalPages - 1} onClick={() => setPage(current + 1)}><ChevronRight className="h-4 w-4" /></Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, DollarSign, Loader2, Upload } from "lucide-react";
import { Button } from "../ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { mileageSubmissionsAPI, mileageTripsAPI, type MileageTrip, type UnpaidMileage } from "../../api/mileage";
import { notificationsAPI } from "../../api/notifications";
import { useRealtimeRefetch } from "../../hooks/useRealtimeRefetch";

// "To Pay" (Jonathan, Dec 6 2026: "make how you navigate the mileage setup a bit more user-friendly. Mileage should be
// able to be paid out at any time, not a specific period of time"). One list of everything not yet paid, for everyone,
// across all weeks, whatever step it is stuck at. Tick the weeks, press Mark as Paid: draft -> submitted -> approved ->
// paid happens in one go. The CRM only records the payment; it does not move any money.

const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n || 0);
const day = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" });
const dayY = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Not submitted", cls: "bg-gray-100 text-gray-600" },
  submitted: { label: "Waiting for approval", cls: "bg-amber-50 text-amber-700" },
  approved: { label: "Approved", cls: "bg-green-50 text-green-700" },
};

interface Person {
  userId: string;
  name: string;
  weeks: UnpaidMileage[];
}

export function MileageToPayTab({ adminId, onChanged, onUpload }: { adminId: string; onChanged?: () => void; onUpload: () => void }) {
  const [rows, setRows] = useState<UnpaidMileage[] | null>(null);
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [openWeek, setOpenWeek] = useState<string | null>(null);
  const [trips, setTrips] = useState<Record<string, MileageTrip[]>>({});
  const [confirm, setConfirm] = useState<{ person: Person; weeks: UnpaidMileage[] } | null>(null);
  const [paying, setPaying] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await mileageSubmissionsAPI.getUnpaid());
    } catch (e: any) {
      toast.error(e.message ?? "Could not load unpaid mileage.");
      setRows((r) => r ?? []);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useRealtimeRefetch(load, ["mileage_submissions", "mileage_trips"], "mileage-to-pay");

  const people = useMemo<Person[]>(() => {
    const map = new Map<string, Person>();
    for (const w of rows ?? []) {
      const p = map.get(w.user_id) ?? { userId: w.user_id, name: w.userName, weeks: [] };
      p.weeks.push(w);
      map.set(w.user_id, p);
    }
    const list = [...map.values()];
    list.forEach((p) => p.weeks.sort((a, b) => a.weekStart.localeCompare(b.weekStart)));
    // your own mileage first, then whoever is owed the most
    return list.sort((a, b) =>
      a.userId === adminId ? -1 : b.userId === adminId ? 1 : sum(b.weeks) - sum(a.weeks));
  }, [rows, adminId]);

  const toggle = (id: string) => setUnticked((s) => {
    const next = new Set(s);
    next.has(id) ? next.delete(id) : next.add(id);
    return next;
  });

  const showTrips = async (id: string) => {
    if (openWeek === id) { setOpenWeek(null); return; }
    setOpenWeek(id);
    try {
      const list = await mileageTripsAPI.getBySubmission(id);
      setTrips((t) => ({ ...t, [id]: list }));
    } catch (e: any) {
      toast.error(e.message ?? "Could not load trips.");
    }
  };

  const pay = async () => {
    if (!confirm) return;
    setPaying(true);
    const { person, weeks } = confirm;
    let done = 0;
    let paidTotal = 0;
    try {
      for (const w of weeks) {
        await mileageSubmissionsAPI.payNow(w.id, adminId);
        done += 1;
        paidTotal += w.total;
      }
      toast.success(`${person.name}: ${money(paidTotal)} marked as paid.`);
    } catch (e: any) {
      toast.error(`${done} of ${weeks.length} weeks were marked paid. ${e.message ?? "Please try the rest again."}`);
    } finally {
      if (done > 0 && person.userId !== adminId) {
        notificationsAPI.create({
          type: "mileage_paid", title: "Mileage Paid",
          message: `Your mileage (${money(paidTotal)}) has been paid.`,
          link: "/mileage", recipient_id: person.userId,
        }).catch(() => {});
      }
      setPaying(false);
      setConfirm(null);
      await load();
      onChanged?.();
    }
  };

  if (rows === null) {
    return <p className="py-16 text-center text-sm text-gray-500"><Loader2 className="mr-2 inline h-4 w-4 animate-spin" />Loading unpaid mileage…</p>;
  }

  if (people.length === 0) {
    return (
      <div className="rounded-xl border bg-white px-6 py-14 text-center">
        <p className="text-base font-bold">Nothing to pay</p>
        <p className="mt-1 text-sm text-gray-500">All mileage has been marked as paid.</p>
        <Button variant="outline" className="mt-4" onClick={onUpload}><Upload className="mr-2 h-4 w-4" />Upload trips</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-gray-600">Everything not paid yet, from any week. Untick a week to leave it for later.</p>
        <p className="text-sm font-semibold">Total unpaid: {money(sum(rows))}</p>
      </div>

      {people.map((p) => {
        const picked = p.weeks.filter((w) => !unticked.has(w.id));
        return (
          <section key={p.userId} className="overflow-hidden rounded-xl border bg-white">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-4 sm:px-5">
              <div>
                <h3 className="text-base font-bold">{p.name}{p.userId === adminId ? " (you)" : ""}</h3>
                <p className="text-xs text-gray-500">
                  {p.weeks.reduce((s, w) => s + w.tripCount, 0)} trip{p.weeks.reduce((s, w) => s + w.tripCount, 0) === 1 ? "" : "s"} · {p.weeks.length} week{p.weeks.length === 1 ? "" : "s"} · {dayY(p.weeks[0].weekStart)} to {dayY(p.weeks[p.weeks.length - 1].weekEnd)}
                </p>
              </div>
              <Button onClick={() => setConfirm({ person: p, weeks: picked })} disabled={picked.length === 0 || paying} className="w-full sm:w-auto">
                <DollarSign className="mr-1 h-4 w-4" />Mark {money(sum(picked))} as Paid
              </Button>
            </header>
            <ul className="divide-y">
              {p.weeks.map((w) => (
                <li key={w.id}>
                  <div className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <input type="checkbox" className="h-4 w-4 shrink-0 accent-black" checked={!unticked.has(w.id)} onChange={() => toggle(w.id)} aria-label={`Include week of ${day(w.weekStart)}`} />
                    <button type="button" onClick={() => showTrips(w.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                      {openWeek === w.id ? <ChevronDown className="h-4 w-4 shrink-0 text-gray-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-gray-400" />}
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{day(w.weekStart)} – {day(w.weekEnd)}</span>
                        <span className="block text-xs text-gray-500">{w.tripCount} trip{w.tripCount === 1 ? "" : "s"} · {w.miles.toFixed(1)} mi</span>
                      </span>
                    </button>
                    <span className={`hidden rounded-full px-2 py-0.5 text-[11px] font-semibold sm:inline ${STATUS[w.status]?.cls ?? ""}`}>{STATUS[w.status]?.label ?? w.status}</span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{money(w.total)}</span>
                  </div>
                  {openWeek === w.id && (
                    <div className="border-t bg-gray-50 px-4 py-2 sm:px-5">
                      {!trips[w.id] ? (
                        <p className="py-2 text-xs text-gray-500">Loading trips…</p>
                      ) : trips[w.id].map((t) => (
                        <div key={t.id} className="flex items-start justify-between gap-3 py-1.5 text-xs">
                          <span className="min-w-0 text-gray-600">
                            <span className="font-medium text-gray-900">{day(t.trip_date)}</span> · {t.start_address.split(",")[0]} → {t.end_address.split(",")[0]}
                            <span className="block text-gray-500">{tripLabel(t)}</span>
                          </span>
                          <span className="shrink-0 tabular-nums">{t.is_personal ? "$0.00" : money(Number(t.payout))}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      <Dialog open={!!confirm} onOpenChange={(o) => { if (!o && !paying) setConfirm(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mark as paid?</DialogTitle>
            <DialogDescription>This records the mileage as paid and moves it to Payment History. It does not send any money.</DialogDescription>
          </DialogHeader>
          {confirm && (
            <DialogBody className="space-y-2">
              <p className="text-sm font-semibold">{confirm.person.name} · {money(sum(confirm.weeks))}</p>
              <ul className="space-y-1 text-sm text-gray-600">
                {confirm.weeks.map((w) => (
                  <li key={w.id} className="flex justify-between gap-3">
                    <span>{day(w.weekStart)} – {day(w.weekEnd)}{w.status !== "approved" ? ` (${STATUS[w.status]?.label.toLowerCase()}, will be approved)` : ""}</span>
                    <span className="tabular-nums">{money(w.total)}</span>
                  </li>
                ))}
              </ul>
            </DialogBody>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)} disabled={paying}>Cancel</Button>
            <Button onClick={pay} disabled={paying}>{paying && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{paying ? "Saving…" : "Mark as Paid"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const sum = (weeks: UnpaidMileage[]) => weeks.reduce((s, w) => s + w.total, 0);

const tripLabel = (t: any) =>
  t.is_personal ? "Personal" : t.is_office ? "Office/Admin" : t.client ? `${t.client.first_name ?? ""} ${t.client.last_name ?? ""}`.trim() : t.project?.name ?? "Business";

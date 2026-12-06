import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { ChevronLeft, ChevronRight, Crosshair, Download, ImageOff, Loader2, MapPin, MapPinOff, Maximize2, SlidersHorizontal, X, Map as MapIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";
import { downloadUrl, installationMapAPI, type MapJob, type MapPhoto } from "@/app/api/installation-map";

function StageTag({ stage, className = "" }: { stage: MapPhoto["stage"]; className?: string }) {
  if (!stage) return null;
  return (
    <span className={`rounded-md px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-white ${stage === "after" ? "bg-green-700/90" : "bg-neutral-900/85"} ${className}`}>
      {stage}
    </span>
  );
}
import { thumbUrl, viewUrl } from "../site-photos-card";
import { ClientQuickView } from "../client-quick-view";

// Installation Map on the Completed tab (Jonathan, Dec 4 2026, Slack "Completed Tab - Map", Figma "Installation-Map"):
// a pin for every completed job; clicking one shows address, scope of work, completed date, job $ and a scroll-through
// of the job site photos, so photos can be pulled for social media (and later shown to clients by employees).

const LeafletMap = lazy(() => import("./leaflet-map"));

const money = (v: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(v);
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
// completed_at is a timestamp; date filters compare the local calendar day ("YYYY-MM-DD")
const localDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA");

const ALL = "__all__";

/** canEdit: admins can place / correct pins by hand (client_locations is admin-write only) */
export function InstallationMapView({ clients, canEdit = false }: { clients: any[]; canEdit?: boolean }) {
  const [jobs, setJobs] = useState<MapJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= 1024);
  const [scope, setScope] = useState(ALL);
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ jobId: string; index: number } | null>(null);
  const [showUnplaced, setShowUnplaced] = useState(false);
  // "View client profile" opens the same quick view as the Pipeline board (Jonathan, Dec 6 2026)
  const [quickClientId, setQuickClientId] = useState<string | null>(null);

  const clientKey = clients.map((c) => c.id).join(",");
  const clientsRef = useRef(clients);
  clientsRef.current = clients;

  const load = useCallback(async (): Promise<MapJob[] | null> => {
    try {
      const list = await installationMapAPI.getJobs(clientsRef.current);
      setJobs(list);
      setError(null);
      return list;
    } catch (e: any) {
      setError(e.message ?? "Could not load the map.");
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [clientKey, load]);

  const unmounted = useRef(false);
  useEffect(() => () => { unmounted.current = true; }, []);

  // Place new/changed addresses: first the server-side Census lookup (batches), then anything the Census couldn't place
  // is looked up from this browser (see installationMapAPI.locateInBrowser). Runs once per map visit.
  // Positions saved before matches were verified (source not ending in "2") are looked up again once.
  const locateRan = useRef(false);
  useEffect(() => {
    if (loading || locateRan.current) return;
    const needsServer = (j: MapJob) => !!j.street && j.locationStatus !== "manual" && !/2$/.test(j.locationSource ?? "");
    const needsBrowser = (j: MapJob) => !!j.street && (j.locationStatus === "pending" || (j.locationStatus === "not_found" && j.locationSource === "none2"));
    if (!jobs.some((j) => needsServer(j) || needsBrowser(j))) return;
    locateRan.current = true;
    (async () => {
      setLocating(true);
      try {
        let latest: MapJob[] = jobs;
        for (let round = 0; round < 10 && !unmounted.current; round++) {
          const res = await installationMapAPI.geocodeMissing();
          if (!res || unmounted.current) break;
          latest = (await load()) ?? latest;
          if (res.remaining <= 0 || res.looked_up === 0) break;
        }
        for (const job of latest.filter(needsBrowser)) {
          if (unmounted.current) return;
          const hit = await installationMapAPI.locateInBrowser(job);
          if (unmounted.current) return;
          setJobs((list) => list.map((j) => j.clientId !== job.clientId ? j
            : hit
              ? { ...j, lat: hit.pos.lat, lng: hit.pos.lng, locationStatus: "ok", locationSource: hit.source, approximate: hit.source === "street2" }
              : { ...j, locationStatus: "not_found", locationSource: "tried2" }));
        }
      } finally {
        if (!unmounted.current) setLocating(false);
      }
    })();
  }, [loading, jobs, load]);

  // Admin: place or correct a pin by hand (click the exact spot on the map)
  const [placing, setPlacing] = useState<MapJob | null>(null);
  const [savingPin, setSavingPin] = useState(false);
  const placePin = useCallback(async (pos: { lat: number; lng: number }) => {
    if (!placing || savingPin) return;
    setSavingPin(true);
    try {
      await installationMapAPI.saveManual(placing, pos);
      setJobs((list) => list.map((j) => j.clientId === placing.clientId
        ? { ...j, lat: pos.lat, lng: pos.lng, locationStatus: "manual", locationSource: "manual", approximate: false }
        : j));
      setSelectedId(placing.clientId);
      setPlacing(null);
      toast.success("Pin saved");
    } catch (e: any) {
      toast.error(e.message || "Could not save the pin.");
    } finally {
      setSavingPin(false);
    }
  }, [placing, savingPin]);

  const scopeOptions = useMemo(() => [...new Set(jobs.flatMap((j) => j.scopes))].sort(), [jobs]);

  const filtered = useMemo(() => jobs.filter((j) => {
    if (scope !== ALL && !j.scopes.includes(scope)) return false;
    if (minAmount && j.value < Number(minAmount)) return false;
    if (maxAmount && j.value > Number(maxAmount)) return false;
    if ((fromDate || toDate) && !j.completedAt) return false;
    if (fromDate && j.completedAt && localDay(j.completedAt) < fromDate) return false;
    if (toDate && j.completedAt && localDay(j.completedAt) > toDate) return false;
    return true;
  }), [jobs, scope, minAmount, maxAmount, fromDate, toDate]);

  const placed = useMemo(
    () => filtered.filter((j): j is MapJob & { lat: number; lng: number } => j.lat != null && j.lng != null),
    [filtered],
  );
  const unplaced = filtered.filter((j) => j.lat == null || j.lng == null);
  const unplacedFinal = unplaced.filter((j) => j.locationStatus === "not_found" || !j.street);
  const totalValue = filtered.reduce((s, j) => s + j.value, 0);
  const hasFilters = scope !== ALL || !!minAmount || !!maxAmount || !!fromDate || !!toDate;
  const clearFilters = () => { setScope(ALL); setMinAmount(""); setMaxAmount(""); setFromDate(""); setToDate(""); };

  const selected = placed.find((j) => j.clientId === selectedId) ?? null;
  useEffect(() => { if (selectedId && !selected) setSelectedId(null); }, [selectedId, selected]);

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-xl border bg-card">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4">
        <p className="text-sm text-red-800"><strong>Error:</strong> {error}</p>
      </div>
    );
  }

  const lightboxJob = lightbox ? jobs.find((j) => j.clientId === lightbox.jobId) : null;

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">{filtered.length} completed installation{filtered.length === 1 ? "" : "s"}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{money(totalValue)} total project value</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {locating && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Placing jobs on the map…
            </span>
          )}
          {unplacedFinal.length > 0 && (
            <button
              type="button"
              onClick={() => setShowUnplaced((v) => !v)}
              className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-amber-700 hover:bg-amber-50"
            >
              <MapPinOff className="h-3.5 w-3.5" />
              {unplacedFinal.length} not on the map
            </button>
          )}
          {hasFilters && (
            <button type="button" onClick={clearFilters} className="text-xs font-semibold text-purple-700 hover:text-purple-900">
              Clear all filters
            </button>
          )}
          <Button variant={filtersOpen ? "secondary" : "outline"} size="sm" onClick={() => setFiltersOpen((o) => !o)} className="min-w-[96px]">
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4" />
              Filters
              {hasFilters && <span className="h-2 w-2 rounded-full bg-purple-600" />}
            </span>
          </Button>
        </div>
      </div>

      {showUnplaced && unplacedFinal.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-xs font-semibold text-amber-900">These jobs couldn't be placed on the map</p>
          <p className="mb-2 text-xs text-amber-800">
            The address is missing or isn't on public maps yet (new streets).{" "}
            {canEdit ? "Use Place on map to drop the pin on the exact spot, or fix the address on the client page." : "Fixing the address on the client page will place it next time the map opens."}
          </p>
          <ul className="space-y-1">
            {unplacedFinal.map((j) => (
              <li key={j.clientId} className="flex flex-wrap items-center gap-x-2 text-xs">
                <Link to={`/clients/${j.clientId}`} className="font-medium text-amber-900 no-underline hover:text-amber-950">{j.name}</Link>
                <span className="text-amber-800">{[j.street, j.cityLine].filter(Boolean).join(", ") || "No address"}</span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => { setPlacing(j); setShowUnplaced(false); setSelectedId(null); }}
                    className="flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold text-purple-700 hover:bg-purple-50"
                  >
                    <Crosshair className="h-3 w-3" /> Place on map
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className={`grid overflow-hidden rounded-xl border bg-card shadow-sm ${filtersOpen ? "lg:grid-cols-[280px_1fr]" : "grid-cols-1"}`}>
        {filtersOpen && (
          <aside className="border-b p-4 lg:border-b-0 lg:border-r">
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h2 className="text-sm font-semibold">Filter installations</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">All filters are optional</p>
              </div>
              <button type="button" onClick={() => setFiltersOpen(false)} className="rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Close filters">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-1">
              <div>
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Scope of work</span>
                <Select value={scope} onValueChange={setScope}>
                  <SelectTrigger className="h-9 text-sm"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All scopes</SelectItem>
                    {scopeOptions.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Dollar amount</span>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <Input type="number" min={0} inputMode="numeric" placeholder="$ Min" value={minAmount} onChange={(e) => setMinAmount(e.target.value)} className="h-9 text-sm" />
                  <span className="text-muted-foreground">–</span>
                  <Input type="number" min={0} inputMode="numeric" placeholder="$ Max" value={maxAmount} onChange={(e) => setMaxAmount(e.target.value)} className="h-9 text-sm" />
                </div>
              </div>
              <div>
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Date completed</span>
                <div className="space-y-2">
                  <label className="grid grid-cols-[40px_1fr] items-center gap-2">
                    <span className="text-xs text-muted-foreground">From</span>
                    <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="h-9 text-sm" />
                  </label>
                  <label className="grid grid-cols-[40px_1fr] items-center gap-2">
                    <span className="text-xs text-muted-foreground">To</span>
                    <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="h-9 text-sm" />
                  </label>
                </div>
              </div>
            </div>
            <div className="mt-5 border-t pt-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Showing</span>
                <strong>{filtered.length} project{filtered.length === 1 ? "" : "s"}</strong>
              </div>
              <Button variant="outline" size="sm" className="mt-3 w-full" onClick={clearFilters} disabled={!hasFilters}>Reset filters</Button>
            </div>
          </aside>
        )}

        <div className="relative isolate h-[480px] overflow-hidden bg-muted lg:h-[620px]">
          <Suspense fallback={<div className="flex h-full items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>}>
            <LeafletMap jobs={placed} selectedId={selectedId} onSelect={placing ? () => {} : setSelectedId} onMapClick={placing ? placePin : null} />
          </Suspense>

          {placing && (
            <div className="absolute inset-x-3 top-3 z-[1100] mx-auto flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200 bg-white/95 px-4 py-3 shadow-lg sm:left-14">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Click the exact spot for {placing.name}</p>
                <p className="truncate text-xs text-muted-foreground">{[placing.street, placing.cityLine].filter(Boolean).join(", ") || "No address"} · zoom in close first</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setPlacing(null)} disabled={savingPin} className="min-w-[80px]">
                <span className="flex items-center gap-2">{savingPin ? <><Loader2 className="h-4 w-4 animate-spin" />Saving</> : <>Cancel</>}</span>
              </Button>
            </div>
          )}

          {placed.length === 0 && !locating && (
            <div className="pointer-events-none absolute inset-0 z-[900] flex items-center justify-center p-4">
              <div className="rounded-xl bg-white/95 px-6 py-5 text-center shadow-lg">
                <MapIcon className="mx-auto mb-2 h-7 w-7 text-muted-foreground" />
                <p className="font-semibold">No installations to show</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {jobs.length === 0 ? "Completed jobs will appear here." : hasFilters ? "Try adjusting your filters." : "None of these jobs could be placed on the map yet."}
                </p>
              </div>
            </div>
          )}

          <div className="pointer-events-none absolute right-3 top-3 z-[900] hidden rounded-lg border bg-white/95 px-3 py-2 shadow-sm sm:block">
            <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Project density</span>
            <span className="flex items-center gap-2 text-[10px] text-muted-foreground">
              Low
              <span className="h-2 w-24 rounded-full bg-gradient-to-r from-[#7c3aed]/25 via-[#ef4444]/45 to-[#f59e0b]/70" />
              High
            </span>
          </div>

          {selected && !placing && (
            <JobCard
              job={selected}
              onAdjust={canEdit ? () => { setPlacing(selected); setSelectedId(null); } : undefined}
              onViewProfile={() => setQuickClientId(selected.clientId)}
              onClose={() => setSelectedId(null)}
              onOpenPhoto={(index) => setLightbox({ jobId: selected.clientId, index })}
            />
          )}
        </div>
      </div>

      <ClientQuickView
        client={quickClientId ? clients.find((c) => c.id === quickClientId) ?? null : null}
        onClose={() => setQuickClientId(null)}
      />

      {lightbox && lightboxJob && lightboxJob.photos.length > 0 && (
        <Lightbox
          job={lightboxJob}
          index={lightbox.index}
          onIndex={(index) => setLightbox({ jobId: lightboxJob.clientId, index })}
          onClose={() => setLightbox(null)}
        />
      )}
    </section>
  );
}

function PhotoThumb({ photo, className }: { photo: MapPhoto; className: string }) {
  const [stage, setStage] = useState<"thumb" | "original" | "broken">("thumb");
  if (stage === "broken") {
    return (
      <div className={`flex flex-col items-center justify-center gap-1 bg-muted text-xs text-muted-foreground ${className}`}>
        <ImageOff className="h-5 w-5" />
        Preview unavailable
      </div>
    );
  }
  return (
    <img
      src={stage === "thumb" ? thumbUrl(photo.url) : photo.url}
      alt={photo.name}
      loading="lazy"
      decoding="async"
      onError={() => setStage(stage === "thumb" ? "original" : "broken")}
      className={`object-cover ${className}`}
    />
  );
}

function JobCard({ job, onClose, onOpenPhoto, onAdjust, onViewProfile }: {
  job: MapJob; onClose: () => void; onOpenPhoto: (index: number) => void; onAdjust?: () => void; onViewProfile: () => void;
}) {
  const [photoIndex, setPhotoIndex] = useState(0);
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setPhotoIndex(0);
    stripRef.current?.scrollTo({ left: 0 });
  }, [job.clientId]);

  const address = [job.street, job.cityLine].filter(Boolean).join(", ");

  return (
    <div className="absolute inset-x-3 bottom-3 z-[1000] max-h-[calc(100%-24px)] overflow-y-auto rounded-2xl border bg-white/95 p-4 shadow-[0_18px_50px_rgba(26,25,41,0.24)] backdrop-blur sm:right-auto sm:w-[520px]">
      <button type="button" onClick={onClose} className="absolute right-3 top-3 rounded-md p-1 text-muted-foreground hover:bg-muted" aria-label="Close job details">
        <X className="h-4 w-4" />
      </button>
      <div className="mb-3 flex items-start gap-3 pr-7">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-purple-700">
          <MapPin className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{job.name}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{address || "No address"}</p>
          {job.approximate && <p className="mt-0.5 text-[11px] font-medium text-amber-700">Placed on the street: this house isn't on public maps yet</p>}
          {onAdjust && (
            <button type="button" onClick={onAdjust} className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-purple-700 hover:text-purple-900">
              <Crosshair className="h-3 w-3" /> {job.approximate ? "Place exact spot" : "Adjust pin"}
            </button>
          )}
        </div>
      </div>

      <div className="mb-3 grid grid-cols-3 gap-2 border-t pt-3">
        <div className="min-w-0">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Scope</span>
          <strong className="mt-1 block text-xs leading-snug">{job.scopes.length ? job.scopes.join(", ") : "—"}</strong>
        </div>
        <div>
          <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Value</span>
          <strong className="mt-1 block text-xs">{money(job.value)}</strong>
        </div>
        <div>
          <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Completed</span>
          <strong className="mt-1 block text-xs">{fmtDate(job.completedAt)}</strong>
        </div>
      </div>

      {job.photos.length > 0 ? (
        <>
          <div
            ref={stripRef}
            className="im-photo-strip flex snap-x snap-mandatory gap-2 overflow-x-auto pb-2"
            onScroll={(e) => {
              const el = e.currentTarget;
              const progress = el.scrollLeft / Math.max(el.scrollWidth - el.clientWidth, 1);
              setPhotoIndex(Math.round(progress * (job.photos.length - 1)));
            }}
          >
            {job.photos.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onOpenPhoto(i)}
                className="group relative min-w-[calc(50%-4px)] snap-start overflow-hidden rounded-xl bg-muted"
                aria-label={`Open photo ${i + 1} of ${job.photos.length}`}
              >
                <PhotoThumb photo={p} className="h-28 w-full sm:h-32" />
                <StageTag stage={p.stage} className="absolute bottom-2 left-2" />
                <span className="absolute inset-0 flex items-center justify-center bg-black/0 text-xs font-semibold text-white opacity-0 transition group-hover:bg-black/35 group-hover:opacity-100">
                  <Maximize2 className="mr-1.5 h-4 w-4" /> Expand
                </span>
              </button>
            ))}
          </div>
          <div className="mt-1 flex items-center justify-between">
            <span className="text-[10px] font-semibold text-muted-foreground">
              {job.photos.length === 1 ? "1 photo" : `Scroll to view all ${job.photos.length} photos`}
            </span>
            {job.photos.length > 1 && job.photos.length <= 12 && (
              <span className="flex gap-1">
                {job.photos.map((p, i) => (
                  <span key={p.id} className={`h-1 rounded-full transition-all ${i === photoIndex ? "w-4 bg-purple-600" : "w-1.5 bg-muted-foreground/30"}`} />
                ))}
              </span>
            )}
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed py-5 text-center">
          <ImageOff className="mb-1.5 h-5 w-5 text-muted-foreground" />
          <p className="text-xs font-semibold">No job site photos</p>
          <p className="text-[11px] text-muted-foreground">Photos uploaded when the job is completed show here.</p>
        </div>
      )}

      <button
        type="button"
        onClick={onViewProfile}
        className="mt-3 flex w-full items-center justify-between rounded-xl bg-purple-50 px-4 py-2.5 text-sm font-semibold text-foreground transition hover:bg-purple-100"
      >
        View client profile
        <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
}

// Full-size viewer shows a 2000 px copy (a few hundred KB) instead of the 5-7 MB phone original; falls back to the original
const largeUrl = (p: MapPhoto) => {
  const base = viewUrl({ mime_type: p.mime, file_url: p.url });
  return base === p.url ? thumbUrl(p.url).replace("width=480&height=480&resize=cover", "width=2000&resize=contain") : base;
};

function LightboxImage({ photo }: { photo: MapPhoto }) {
  const [src, setSrc] = useState(() => largeUrl(photo));
  const [loaded, setLoaded] = useState(false);
  return (
    <>
      {!loaded && <Loader2 className="absolute h-8 w-8 animate-spin text-white/70" />}
      <img
        src={src}
        alt={photo.name}
        onLoad={() => setLoaded(true)}
        onError={() => { if (src !== photo.url) setSrc(photo.url); else setLoaded(true); }}
        className={`mx-auto max-h-[72vh] w-auto max-w-full rounded-2xl object-contain shadow-2xl transition-opacity ${loaded ? "opacity-100" : "opacity-0"}`}
      />
    </>
  );
}

function Lightbox({ job, index, onIndex, onClose }: { job: MapJob; index: number; onIndex: (i: number) => void; onClose: () => void }) {
  const n = job.photos.length;
  const photo = job.photos[Math.min(index, n - 1)];
  const prev = () => onIndex((index - 1 + n) % n);
  const next = () => onIndex((index + 1) % n);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowLeft") prev();
      else if (e.key === "ArrowRight") next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="fixed inset-0 z-[6000] flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={`Photos for ${job.name}`}>
      <button type="button" className="absolute inset-0 cursor-default" onClick={onClose} aria-label="Close photo viewer" />
      <button type="button" onClick={onClose} className="absolute right-4 top-4 z-10 rounded-full bg-white/15 p-3 text-white hover:bg-white/25" aria-label="Close">
        <X className="h-5 w-5" />
      </button>
      <figure className="relative z-10 w-full max-w-5xl">
        <div className="relative flex min-h-[40vh] items-center justify-center">
          <LightboxImage key={photo.id} photo={photo} />
          <span className="absolute left-3 top-3 flex items-center gap-2">
            <span className="rounded-full bg-black/70 px-3 py-1.5 text-xs font-bold text-white">{index + 1} / {n}</span>
            <StageTag stage={photo.stage} />
          </span>
          <a
            href={downloadUrl(photo)}
            download={photo.name}
            className="absolute right-3 top-3 flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1.5 text-xs font-semibold text-foreground no-underline shadow hover:bg-white"
          >
            <Download className="h-3.5 w-3.5" /> Download
          </a>
          {n > 1 && (
            <>
              <button type="button" onClick={prev} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-3 text-foreground shadow-lg hover:bg-white" aria-label="Previous photo">
                <ChevronLeft className="h-5 w-5" />
              </button>
              <button type="button" onClick={next} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-3 text-foreground shadow-lg hover:bg-white" aria-label="Next photo">
                <ChevronRight className="h-5 w-5" />
              </button>
            </>
          )}
        </div>
        <figcaption className="mt-3 text-center text-sm font-semibold text-white">
          {job.name} · {new Date(photo.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
        </figcaption>
        {n > 1 && (
          <div className="mx-auto mt-3 flex max-w-xl gap-2 overflow-x-auto pb-2">
            {job.photos.map((p, i) => (
              <button
                key={p.id}
                type="button"
                onClick={() => onIndex(i)}
                className={`relative shrink-0 overflow-hidden rounded-lg border-2 transition ${i === index ? "border-white opacity-100" : "border-transparent opacity-50 hover:opacity-80"}`}
                aria-label={`View photo ${i + 1}`}
              >
                <PhotoThumb photo={p} className="h-14 w-24" />
                {p.stage && <span className="absolute bottom-0.5 left-1 text-[8px] font-bold uppercase text-white drop-shadow">{p.stage}</span>}
              </button>
            ))}
          </div>
        )}
      </figure>
    </div>
  );
}

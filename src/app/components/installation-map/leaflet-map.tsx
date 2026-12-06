import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./installation-map.css";
import type { MapJob } from "@/app/api/installation-map";

type Placed = MapJob & { lat: number; lng: number };

// Butler's service area (Huntsville / Madison, AL) when there are no pins to fit
const HOME: [number, number] = [34.735, -86.66];

// Nearby jobs merge into one "N projects" bubble until zoomed in (same rule as Jonathan's Figma code)
function groupByProximity(jobs: Placed[], zoom: number) {
  if (zoom >= 13) return jobs.map((j) => ({ jobs: [j], lat: j.lat, lng: j.lng }));
  const threshold = zoom <= 10 ? 0.12 : 0.055;
  const groups: { jobs: Placed[]; lat: number; lng: number }[] = [];
  for (const j of jobs) {
    const g = groups.find((x) => Math.hypot(j.lat - x.lat, (j.lng - x.lng) * 0.82) < threshold);
    if (g) {
      g.jobs.push(j);
      g.lat = g.jobs.reduce((s, x) => s + x.lat, 0) / g.jobs.length;
      g.lng = g.jobs.reduce((s, x) => s + x.lng, 0) / g.jobs.length;
    } else {
      groups.push({ jobs: [j], lat: j.lat, lng: j.lng });
    }
  }
  return groups;
}

export default function LeafletMap({
  jobs,
  selectedId,
  onSelect,
}: {
  jobs: Placed[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const fittedRef = useRef(false);
  const [zoom, setZoom] = useState(10);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!containerRef.current) return;
    // mouse-wheel zoom only after the map is clicked, so scrolling the page past the map doesn't zoom it by accident
    const map = L.map(containerRef.current, { zoomControl: true, scrollWheelZoom: false }).setView(HOME, 10);
    map.on("click", () => map.scrollWheelZoom.enable());
    map.on("mouseout", () => map.scrollWheelZoom.disable());
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on("zoomend", () => setZoom(map.getZoom()));
    mapRef.current = map;
    // the map's box can change size after first paint (filters panel opening/closing)
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(containerRef.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  // first time pins arrive, frame all of them
  useEffect(() => {
    const map = mapRef.current;
    if (!map || fittedRef.current || jobs.length === 0) return;
    fittedRef.current = true;
    if (jobs.length === 1) map.setView([jobs[0].lat, jobs[0].lng], 13);
    else map.fitBounds(L.latLngBounds(jobs.map((j) => [j.lat, j.lng] as [number, number])), { padding: [40, 40], maxZoom: 13 });
  }, [jobs]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();

    for (const j of jobs) {
      const density = jobs.filter((n) => Math.hypot(j.lat - n.lat, (j.lng - n.lng) * 0.82) < 0.075).length;
      for (const ring of [
        { radius: 24 + density * 8, color: "#f59e0b", opacity: 0.08 },
        { radius: 15 + density * 6, color: "#ef4444", opacity: 0.1 },
        { radius: 8 + density * 3, color: "#7c3aed", opacity: 0.14 },
      ]) {
        L.circleMarker([j.lat, j.lng], { radius: ring.radius, stroke: false, fillColor: ring.color, fillOpacity: ring.opacity, interactive: false }).addTo(layer);
      }
    }

    for (const g of groupByProximity(jobs, zoom)) {
      if (g.jobs.length > 1) {
        const icon = L.divIcon({
          className: "",
          html: `<div class="im-cluster"><strong>${g.jobs.length}</strong><span>projects</span></div>`,
          iconSize: [58, 58],
          iconAnchor: [29, 29],
        });
        L.marker([g.lat, g.lng], { icon, title: `${g.jobs.length} projects nearby, click to zoom in`, zIndexOffset: 500 })
          .on("click", () => map.flyTo([g.lat, g.lng], Math.min(zoom + 2, 14), { duration: 0.55 }))
          .addTo(layer);
      } else {
        const j = g.jobs[0];
        const selected = j.clientId === selectedId;
        const icon = L.divIcon({
          className: "",
          html: `<div class="im-pin${selected ? " is-selected" : ""}"><span class="im-pin-dot"></span></div>`,
          iconSize: [28, 28],
          iconAnchor: [14, 14],
        });
        L.marker([j.lat, j.lng], { icon, title: j.name, zIndexOffset: selected ? 1000 : 0 })
          .on("click", () => onSelectRef.current(j.clientId))
          .addTo(layer);
      }
    }
  }, [jobs, zoom, selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    const sel = jobs.find((j) => j.clientId === selectedId);
    if (map && sel) map.flyTo([sel.lat, sel.lng], Math.max(map.getZoom(), 13), { duration: 0.55 });
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={containerRef} className="absolute inset-0 h-full w-full" aria-label="Completed installations map" />;
}

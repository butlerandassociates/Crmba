import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./installation-map.css";
import type { MapJob } from "@/app/api/installation-map";

type Placed = MapJob & { lat: number; lng: number };

// Butler's service area (Huntsville / Madison, AL) when there are no pins to fit
const HOME: [number, number] = [34.735, -86.66];

// Pins that would overlap on screen (closer than CLUSTER_PX) merge into one "N projects" bubble. Pixel distance, not
// miles, so a bubble only stands in for pins that really sit on top of each other and never drifts far from them
// (Jonathan, Dec 6: a fixed ~5 km radius put bubbles at averaged spots that matched no address).
const CLUSTER_PX = 34;
function groupOnScreen(map: L.Map, jobs: Placed[], zoom: number) {
  const groups: { jobs: Placed[]; lat: number; lng: number; pt: L.Point }[] = [];
  for (const j of jobs) {
    const pt = map.project([j.lat, j.lng], zoom);
    const g = groups.find((x) => x.pt.distanceTo(pt) < CLUSTER_PX);
    if (g) {
      g.jobs.push(j);
      g.lat = g.jobs.reduce((s, x) => s + x.lat, 0) / g.jobs.length;
      g.lng = g.jobs.reduce((s, x) => s + x.lng, 0) / g.jobs.length;
      g.pt = map.project([g.lat, g.lng], zoom);
    } else {
      groups.push({ jobs: [j], lat: j.lat, lng: j.lng, pt });
    }
  }
  return groups;
}

export default function LeafletMap({
  jobs,
  selectedId,
  onSelect,
  onMapClick,
}: {
  jobs: Placed[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** set while an admin is placing a pin by hand: the next click on the map gives the spot */
  onMapClick?: ((pos: { lat: number; lng: number }) => void) | null;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const fittedRef = useRef(false);
  const [zoom, setZoom] = useState(10);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onMapClickRef = useRef(onMapClick);
  onMapClickRef.current = onMapClick;

  useEffect(() => {
    if (!containerRef.current) return;
    // mouse-wheel zoom only after the map is clicked, so scrolling the page past the map doesn't zoom it by accident
    const map = L.map(containerRef.current, { zoomControl: true, scrollWheelZoom: false }).setView(HOME, 10);
    map.on("click", (e: L.LeafletMouseEvent) => {
      map.scrollWheelZoom.enable();
      onMapClickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
    });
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

    for (const g of groupOnScreen(map, jobs, zoom)) {
      if (g.jobs.length > 1) {
        const icon = L.divIcon({
          className: "",
          html: `<div class="im-cluster"><strong>${g.jobs.length}</strong><span>jobs</span></div>`,
          iconSize: [58, 58],
          iconAnchor: [29, 29],
        });
        L.marker([g.lat, g.lng], { icon, title: `${g.jobs.length} projects nearby, click to zoom in`, zIndexOffset: 500 })
          .on("click", () => {
            // zoom until the group's pins separate; pins at the exact same spot (same house) stop at street level
            const bounds = L.latLngBounds(g.jobs.map((x) => [x.lat, x.lng] as [number, number]));
            if (bounds.getNorthEast().equals(bounds.getSouthWest())) map.flyTo([g.lat, g.lng], 17, { duration: 0.55 });
            else map.flyToBounds(bounds, { padding: [60, 60], maxZoom: 18, duration: 0.55 });
          })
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
    if (map && sel) map.flyTo([sel.lat, sel.lng], Math.max(map.getZoom(), 16), { duration: 0.55 });
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 h-full w-full ${onMapClick ? "[&_.leaflet-container]:cursor-crosshair cursor-crosshair" : ""}`}
      aria-label="Completed installations map"
    />
  );
}

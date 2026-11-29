// Leaflet-Karte ohne jede Beschriftung (nur Umrisse aus Natural Earth).
// Es gibt genau eine Karteninstanz, deren Element bei jedem Neuzeichnen wiederverwendet wird.
/* global L, topojson */
import { MAPS } from '../shared/maps.js';

const COLORS = {
  land: '#efe7cf',
  landDim: '#d8d5cb',
  border: '#8c8166',
  water: '#9cc3e6',
  river: '#7eb1de',
  admin: '#b3a684',
};

let el = null;
let map = null;
let geoPromise = null;
let layers = null;
let currentId = null;
let overlay = null;
let markerLayer = null;
let clickHandler = null;

export function mapElement() {
  if (!el) el = document.createElement('div');
  el.style.height = '100%';
  return el;
}

function loadGeo() {
  geoPromise ??= Promise.all([fetch('/maps/world.json').then((r) => r.json()), fetch('/maps/admin1.json').then((r) => r.json())]);
  return geoPromise;
}

async function ensure() {
  if (map) return map;
  map = L.map(mapElement(), {
    attributionControl: false,
    zoomControl: true,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    doubleClickZoom: false,
    worldCopyJump: false,
    preferCanvas: true,
    maxBoundsViscosity: 1,
  });
  map.setView([30, 10], 2);
  map.on('click', (e) => clickHandler?.(e.latlng));
  const [world, admin] = await loadGeo();
  const renderer = L.canvas({ padding: 0.5 });
  layers = {
    countries: L.geoJSON(topojson.feature(world, world.objects.countries), {
      renderer,
      interactive: false,
      style: () => ({ color: COLORS.border, weight: 0.8, fillColor: COLORS.land, fillOpacity: 1 }),
    }).addTo(map),
    lakes: L.geoJSON(topojson.feature(world, world.objects.lakes), {
      renderer,
      interactive: false,
      style: { stroke: false, fillColor: COLORS.water, fillOpacity: 1 },
    }).addTo(map),
    rivers: L.geoJSON(topojson.feature(world, world.objects.rivers), {
      renderer,
      interactive: false,
      style: { color: COLORS.river, weight: 1.1, opacity: 0.9 },
    }).addTo(map),
    admin,
  };
  markerLayer = L.layerGroup().addTo(map);
  return map;
}

/** Karte an ihren Platz hängen und Ausschnitt/Markierungen setzen */
export async function showMap(mapId, { markers = [], lines = [], onClick = null, fitMarkers = false } = {}) {
  clickHandler = onClick;
  const m = await ensure();
  m.invalidateSize();
  const def = MAPS[mapId] ?? MAPS.welt;
  if (currentId !== mapId) {
    currentId = mapId;
    layers.countries.setStyle((f) => ({
      color: COLORS.border,
      weight: 0.8,
      fillColor: def.focus && f.properties.id !== def.focus ? COLORS.landDim : COLORS.land,
      fillOpacity: 1,
    }));
    layers.rivers.setStyle({ opacity: mapId === 'welt' ? 0 : 0.9 });
    overlay?.remove();
    overlay = null;
    if (def.admin && layers.admin.objects[def.admin]) {
      overlay = L.geoJSON(topojson.mesh(layers.admin, layers.admin.objects[def.admin], (a, b) => a !== b), {
        interactive: false,
        style: { color: COLORS.admin, weight: 1, dashArray: '4 3' },
      }).addTo(m);
    }
    const bounds = L.latLngBounds(def.bounds);
    m.setMaxBounds(null);
    m.setMinZoom(0);
    m.setMaxZoom(18);
    m.fitBounds(bounds, { padding: [8, 8], animate: false });
    const z = m.getZoom();
    m.setMinZoom(z - 0.5);
    m.setMaxZoom(z + 4);
    m.setMaxBounds(bounds.pad(0.25));
  }
  markerLayer.clearLayers();
  for (const ln of lines) {
    L.polyline(ln.points, { color: ln.color, weight: 2.5, dashArray: '6 5', interactive: false }).addTo(markerLayer);
  }
  for (const mk of markers) {
    const icon =
      mk.type === 'target'
        ? L.divIcon({ className: '', html: '<div class="target-pin">⭐</div>', iconSize: [30, 30], iconAnchor: [15, 15] })
        : L.divIcon({ className: '', html: `<div class="pin ${mk.cls}"></div>`, iconSize: [22, 22], iconAnchor: [11, 24] });
    const marker = L.marker([mk.lat, mk.lon], { icon, interactive: Boolean(mk.label), keyboard: false }).addTo(markerLayer);
    if (mk.label) marker.bindTooltip(mk.label, { permanent: true, direction: 'top', offset: [0, mk.type === 'target' ? -14 : -24] });
  }
  if (fitMarkers && markers.length > 1) {
    const b = L.latLngBounds(markers.map((mk) => [mk.lat, mk.lon]));
    const def2 = L.latLngBounds(def.bounds);
    if (!def2.contains(b)) return;
    m.fitBounds(b.pad(0.4), { maxZoom: m.getZoom(), animate: true });
  }
}

/** Beim Rundenwechsel wieder den Gesamtausschnitt zeigen */
export function resetView() {
  currentId = null;
}

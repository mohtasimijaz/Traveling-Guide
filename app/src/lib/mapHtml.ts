import { shortPriceLabel } from './price';
import type { LatLng, Place } from './types';

export interface MapPin {
  id: string;
  lat: number;
  lng: number;
  label: string;
  color: string;
}

export const PIN_COLORS = {
  band1: '#1F7A4D',
  band2: '#A86A00',
  band3: '#C2491C',
  free: '#0E6E6B',
  unknown: '#5B6B73',
  need: '#4A51A8',
};

/** Most pins the map draws at once; more than this makes low-end Android phones stutter. */
export const MAX_PINS = 250;

export function pinColor(p: Pick<Place, 'free' | 'priceBand' | 'category'>): string {
  if (p.category === 'need') return PIN_COLORS.need;
  if (p.free) return PIN_COLORS.free;
  if (p.priceBand === 1) return PIN_COLORS.band1;
  if (p.priceBand === 2) return PIN_COLORS.band2;
  if (p.priceBand === 3 || p.priceBand === 4) return PIN_COLORS.band3;
  return PIN_COLORS.unknown;
}

export function truncate(s: string, max: number): string {
  const chars = Array.from(s);
  return chars.length <= max ? s : `${chars.slice(0, max - 1).join('').trimEnd()}…`;
}

export function toPins(places: Place[], max = MAX_PINS): MapPin[] {
  return places.slice(0, max).map((p) => ({
    id: p.id,
    lat: p.lat,
    lng: p.lng,
    label: shortPriceLabel(p) ?? truncate(p.name, 16),
    color: pinColor(p),
  }));
}

/**
 * JSON that is safe to place inside a <script> tag. Place names come from OpenStreetMap,
 * which anyone can edit, so "</script>" and friends must never reach the HTML parser.
 */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export const MAPLIBRE_VERSION = '4.7.1';
/**
 * Fingerprints of the exact MapLibre files for MAPLIBRE_VERSION (checked against two CDNs). The
 * map page refuses the files if the CDN ever serves anything else. Update them with the version:
 * curl -sL <url> | openssl dgst -sha384 -binary | openssl base64 -A
 */
export const MAPLIBRE_JS_SRI = 'sha384-SYKAG6cglRMN0RVvhNeBY0r3FYKNOJtznwA0v7B5Vp9tr31xAHsZC0DqkQ/pZDmj';
export const MAPLIBRE_CSS_SRI = 'sha384-MinO0mNliZ3vwppuPOUnGa+iq619pfMhLVUXfC4LHwSCvF9H+6P/KO4Q7qBOYV5V';
export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
/** OpenFreeMap's dark style, for the dark theme. */
export const MAP_STYLE_URL_DARK = 'https://tiles.openfreemap.org/styles/dark';

export interface MapInit {
  center: LatLng;
  zoom?: number;
  user?: LatLng | null;
  pins: MapPin[];
  selectedId?: string | null;
  /** Dark map for the dark theme. */
  dark?: boolean;
}

/**
 * A self-contained page running MapLibre with free OpenFreeMap tiles. It talks to the app
 * with small JSON messages: the app sends {type: 'setPins' | 'select' | 'center' | 'user'},
 * the map replies {type: 'ready' | 'select' | 'error'}. Works in a WebView and an iframe.
 */
export function buildMapHtml(init: MapInit): string {
  const data = safeJson({ ...init, zoom: init.zoom ?? 14 });
  return `<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.css" integrity="${MAPLIBRE_CSS_SRI}" crossorigin="anonymous">
<style>
html,body,#map{margin:0;height:100%;width:100%;background:${init.dark ? '#1B2529' : '#ECE6DA'};font-family:-apple-system,Roboto,sans-serif}
/* MapLibre places each marker by setting transform on .pin-wrap. Anything that animates or scales goes
   on the inner .pin; otherwise it overrides that position and every pin jumps to the top-left corner. */
.pin-wrap{cursor:pointer}
.pin-wrap.sel{z-index:5}
.pin{padding:6px 10px;border-radius:12px;color:#fff;font-weight:800;font-size:12px;border:2px solid #fff;box-shadow:0 4px 12px rgba(11,31,42,.25);white-space:nowrap;transition:transform .15s;transform-origin:50% 100%;animation:drop .5s cubic-bezier(.2,.8,.3,1.2) both}
.pin-wrap.sel .pin{background:#0B1F2A!important;transform:scale(1.15)}
.me{width:16px;height:16px;border-radius:50%;background:#2F7BEA;border:3px solid #fff;box-shadow:0 0 0 6px rgba(47,123,234,.25)}
.err{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;color:${init.dark ? '#EDF2F4' : '#0B1F2A'};font-size:15px}
@keyframes drop{from{opacity:0;transform:translateY(-14px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.pin{animation:none}}
</style></head>
<body><div id="map"></div>
<script>
(function(){
  var init = ${data};
  var markers = {}; var selected = init.selectedId || null; var map = null; var meMarker = null;
  function send(msg){
    try {
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(msg));
      else if (window.parent && window.parent !== window) { msg.__kgmap = true; window.parent.postMessage(msg, '*'); }
    } catch (e) {}
  }
  function fail(text){
    var d = document.createElement('div'); d.className = 'err'; d.textContent = text;
    document.body.appendChild(d); send({ type: 'error' });
  }
  function setSelected(id){
    if (selected && markers[selected]) markers[selected].getElement().classList.remove('sel');
    selected = id || null;
    if (selected && markers[selected]) markers[selected].getElement().classList.add('sel');
  }
  function setPins(pins){
    Object.keys(markers).forEach(function(k){ markers[k].remove(); });
    markers = {};
    (pins || []).forEach(function(p, i){
      if (typeof p.lat !== 'number' || typeof p.lng !== 'number') return;
      var el = document.createElement('div');
      el.className = 'pin-wrap';
      el.setAttribute('role', 'button');
      var pin = document.createElement('div');
      pin.className = 'pin'; pin.textContent = String(p.label || '');
      pin.style.background = /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : '#5B6B73';
      pin.style.animationDelay = Math.min(i * 25, 600) + 'ms';
      el.appendChild(pin);
      el.addEventListener('click', function(ev){ ev.stopPropagation(); setSelected(p.id); send({ type: 'select', id: p.id }); });
      markers[p.id] = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map);
    });
    setSelected(selected);
  }
  function setUser(u){
    if (!u) { if (meMarker) { meMarker.remove(); meMarker = null; } return; }
    if (!meMarker) { var el = document.createElement('div'); el.className = 'me'; meMarker = new maplibregl.Marker({ element: el }); meMarker.setLngLat([u.lng, u.lat]).addTo(map); }
    else meMarker.setLngLat([u.lng, u.lat]);
  }
  function handle(msg){
    if (!msg || !map) return;
    if (msg.type === 'setPins') { if ('selectedId' in msg) selected = msg.selectedId; setPins(msg.pins); }
    else if (msg.type === 'select') { setSelected(msg.id); var m = markers[msg.id]; if (m) map.easeTo({ center: m.getLngLat(), duration: 400 }); }
    else if (msg.type === 'center') map.easeTo({ center: [msg.lng, msg.lat], zoom: msg.zoom || map.getZoom(), duration: 500 });
    else if (msg.type === 'user') setUser(msg.user);
    else if (msg.type === 'inset') map.setPadding({ top: 0, left: 0, right: 0, bottom: Math.max(0, Math.min(Number(msg.bottom) || 0, 600)) });
  }
  window.__receive = handle;
  window.addEventListener('message', function(e){
    var d = e.data;
    if (typeof d === 'string') { try { d = JSON.parse(d); } catch (err) { return; } }
    if (d && d.__kghost) handle(d);
  });
  document.addEventListener('message', function(e){ try { handle(JSON.parse(e.data)); } catch (err) {} });
  var s = document.createElement('script');
  s.src = 'https://unpkg.com/maplibre-gl@${MAPLIBRE_VERSION}/dist/maplibre-gl.js';
  s.integrity = '${MAPLIBRE_JS_SRI}';
  s.crossOrigin = 'anonymous';
  s.onerror = function(){ fail('The map could not load. Check your internet connection.'); };
  s.onload = function(){
    try {
      map = new maplibregl.Map({ container: 'map', style: '${init.dark ? MAP_STYLE_URL_DARK : MAP_STYLE_URL}', center: [init.center.lng, init.center.lat], zoom: init.zoom, attributionControl: { compact: true } });
      window.__map = map; // handy when debugging from devtools
      map.on('load', function(){ setPins(init.pins); setUser(init.user); send({ type: 'ready' }); });
      map.on('click', function(){ setSelected(null); send({ type: 'select', id: null }); });
      map.on('error', function(){});
    } catch (e) { fail('The map could not start on this device.'); }
  };
  document.head.appendChild(s);
})();
</script></body></html>`;
}

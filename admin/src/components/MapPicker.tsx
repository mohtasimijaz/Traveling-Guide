import { useEffect, useRef } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { LatLng } from '../placeLib';

const KARACHI_CENTER: LatLng = { lat: 24.8607, lng: 67.0292 };

/** Free OpenFreeMap map: click anywhere or drag the pin to set the place's location. */
export function MapPicker({ value, onChange }: { value: LatLng | null; onChange: (p: LatLng) => void }) {
  const box = useRef<HTMLDivElement | null>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const marker = useRef<maplibregl.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    if (!box.current) return;
    const start = value ?? KARACHI_CENTER;
    const m = new maplibregl.Map({ container: box.current, style: 'https://tiles.openfreemap.org/styles/liberty', center: [start.lng, start.lat], zoom: value ? 16 : 11 });
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    const pin = new maplibregl.Marker({ color: '#F26B3A', draggable: true });
    if (value) pin.setLngLat([value.lng, value.lat]).addTo(m);
    pin.on('dragend', () => {
      const ll = pin.getLngLat();
      onChangeRef.current({ lat: ll.lat, lng: ll.lng });
    });
    m.on('click', (e) => {
      pin.setLngLat(e.lngLat).addTo(m);
      onChangeRef.current({ lat: e.lngLat.lat, lng: e.lngLat.lng });
    });
    map.current = m;
    marker.current = pin;
    return () => m.remove();
    // The map is created once; later value changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Coordinates typed or pasted into the form move the pin and the map.
  useEffect(() => {
    if (!value || !map.current || !marker.current) return;
    const cur = marker.current.getLngLat?.();
    if (cur && Math.abs(cur.lat - value.lat) < 1e-7 && Math.abs(cur.lng - value.lng) < 1e-7) return;
    marker.current.setLngLat([value.lng, value.lat]).addTo(map.current);
    map.current.easeTo({ center: [value.lng, value.lat], zoom: Math.max(map.current.getZoom(), 15) });
  }, [value]);

  return <div ref={box} style={{ height: 300, borderRadius: 14, overflow: 'hidden', border: '1px solid var(--line)' }} role="application" aria-label="Map: click to set the location" />;
}

import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { buildMapHtml } from '@/lib/mapHtml';
import { colors, currentScheme } from '@/theme';
import type { MapHandle, MapViewProps } from './MapView';

export type { MapHandle, MapViewProps } from './MapView';

/** Web build: the same MapLibre page inside an iframe, talking over postMessage. */
export const MapView = forwardRef<MapHandle, MapViewProps>(function MapView(props, ref) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const propsRef = useRef(props);
  useEffect(() => {
    propsRef.current = props;
  });
  // Served from a blob: URL rather than srcdoc. A srcdoc page's address is "about:srcdoc", which
  // MapLibre sends as the referrer of its tile requests; the browser rejects that and tiles hang.
  const [src, setSrc] = useState<string | null>(null);
  // Rebuilt only when the theme changes (dark map tiles).
  const dark = currentScheme() === 'dark';
  useEffect(() => {
    const p = propsRef.current;
    const html = buildMapHtml({ center: p.initialCenter, zoom: p.initialZoom, user: p.user, pins: p.pins, selectedId: p.selectedId, dark });
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [dark]);

  const send = (msg: object) => frame.current?.contentWindow?.postMessage({ ...msg, __kghost: true }, '*');

  useImperativeHandle(ref, () => ({
    setPins: (pins, selectedId) => send({ type: 'setPins', pins, selectedId: selectedId ?? null }),
    select: (id) => send({ type: 'select', id }),
    center: (p, zoom) => send({ type: 'center', lat: p.lat, lng: p.lng, zoom }),
    setUser: (p) => send({ type: 'user', user: p }),
    setBottomInset: (px) => send({ type: 'inset', bottom: px }),
  }));

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const msg = e.data;
      if (!msg || !msg.__kgmap) return;
      if (msg.type === 'select') propsRef.current.onSelect?.(typeof msg.id === 'string' ? msg.id : null);
      else if (msg.type === 'ready') propsRef.current.onReady?.();
      else if (msg.type === 'error') propsRef.current.onError?.();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <View style={StyleSheet.absoluteFill}>
      {src
        ? React.createElement('iframe', {
            ref: frame,
            src,
            title: 'Map',
            // allow-same-origin lets MapLibre start its tile workers. The page is our own generated
            // HTML (place data is escaped by safeJson), so this is safe here.
            sandbox: 'allow-scripts allow-same-origin',
            style: { border: 0, width: '100%', height: '100%', background: colors.mapBg },
          })
        : null}
    </View>
  );
});

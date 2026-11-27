import React, { forwardRef, useImperativeHandle, useMemo, useRef } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { WebView as RNWebView } from 'react-native-webview';
import { buildMapHtml, safeJson, type MapPin } from '@/lib/mapHtml';
import type { LatLng } from '@/lib/types';
import { colors, currentScheme } from '@/theme';

export interface MapHandle {
  setPins: (pins: MapPin[], selectedId?: string | null) => void;
  select: (id: string | null) => void;
  center: (p: LatLng, zoom?: number) => void;
  setUser: (p: LatLng | null) => void;
  /** Pixels at the bottom of the map hidden behind a card; centring keeps pins above it. */
  setBottomInset: (px: number) => void;
}

export interface MapViewProps {
  initialCenter: LatLng;
  initialZoom?: number;
  user?: LatLng | null;
  pins: MapPin[];
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  onReady?: () => void;
  onError?: () => void;
}

// The package's prop types intersect iOS/Android/Windows props into "never" under React 19 types,
// so the component is typed loosely here; the props used below are standard on both platforms.
const WebView = RNWebView as unknown as React.ComponentType<Record<string, unknown> & { ref?: React.Ref<unknown> }>;

/** MapLibre map in a WebView (native). The web build uses MapView.web.tsx. */
export const MapView = forwardRef<MapHandle, MapViewProps>(function MapView(props, ref) {
  const web = useRef<{ injectJavaScript: (js: string) => void } | null>(null);
  // The page is built once (and again only when the theme changes); later updates go through
  // messages so the map never reloads.
  const dark = currentScheme() === 'dark';
  const html = useMemo(
    () => buildMapHtml({ center: props.initialCenter, zoom: props.initialZoom, user: props.user, pins: props.pins, selectedId: props.selectedId, dark }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dark]
  );
  const send = (msg: object) => web.current?.injectJavaScript(`window.__receive && window.__receive(${safeJson(msg)});true;`);

  useImperativeHandle(ref, () => ({
    setPins: (pins, selectedId) => send({ type: 'setPins', pins, selectedId: selectedId ?? null }),
    select: (id) => send({ type: 'select', id }),
    center: (p, zoom) => send({ type: 'center', lat: p.lat, lng: p.lng, zoom }),
    setUser: (p) => send({ type: 'user', user: p }),
    setBottomInset: (px) => send({ type: 'inset', bottom: px }),
  }));

  const onMessage = (e: { nativeEvent: { data: string } }) => {
    try {
      const msg = JSON.parse(e.nativeEvent.data);
      if (msg.type === 'select') props.onSelect?.(typeof msg.id === 'string' ? msg.id : null);
      else if (msg.type === 'ready') props.onReady?.();
      else if (msg.type === 'error') props.onError?.();
    } catch {
      // Ignore malformed messages.
    }
  };

  return (
    <View style={StyleSheet.absoluteFill}>
      <WebView
        ref={web}
        source={{ html, baseUrl: 'https://karachiguide.local/' }}
        originWhitelist={['*']}
        onMessage={onMessage}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        style={{ backgroundColor: colors.mapBg }}
        onShouldStartLoadWithRequest={(req: { url: string }) => {
          if (req.url.startsWith('https://karachiguide.local') || req.url === 'about:blank') return true;
          // Links inside the map (e.g. map attribution) open in the browser, not inside the map.
          if (/^https?:\/\//.test(req.url)) Linking.openURL(req.url).catch(() => {});
          return false;
        }}
      />
    </View>
  );
});

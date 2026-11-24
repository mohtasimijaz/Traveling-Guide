import { useCallback, useEffect, useState } from 'react';
import type { Category, LatLng, Place, PriceBand } from '@/lib/types';
import { placesService } from '@/services/places';
import { useStableCenter } from './useStableCenter';

export interface NearbyState {
  places: Place[];
  loading: boolean;
  error: boolean;
  fromCache: boolean;
  /** True when loading has taken over 6 s (busy free map servers), so screens can explain the wait. */
  slow: boolean;
  reload: () => void;
}

interface Result {
  key: string;
  places: Place[];
  error: boolean;
  fromCache: boolean;
}

/** Loads places around a point and reloads when the point, radius or category changes. */
export function useNearby(position: LatLng, radiusM: number, category?: Category, maxBand?: PriceBand): NearbyState {
  // Reload after the user has moved a street or two, not on every GPS update.
  const center = useStableCenter(position);
  const [nonce, setNonce] = useState(0);
  const [result, setResult] = useState<Result>({ key: '', places: [], error: false, fromCache: false });
  const [slowFor, setSlowFor] = useState('');
  const key = `${center.lat}:${center.lng}:${radiusM}:${category ?? ''}:${maxBand ?? ''}:${nonce}`;

  useEffect(() => {
    const controller = new AbortController();
    placesService
      .nearby({ center: { lat: center.lat, lng: center.lng }, radiusM, category, maxBand, signal: controller.signal })
      .then((r) => {
        if (!controller.signal.aborted) setResult({ key, places: r.places, error: false, fromCache: r.fromCache });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult((prev) => ({ key, places: prev.places, error: true, fromCache: false }));
      });
    const slowTimer = setTimeout(() => setSlowFor(key), 6000);
    return () => {
      controller.abort();
      clearTimeout(slowTimer);
    };
    // `key` already encodes every input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  // While a new request runs, keep showing the previous places so the screen doesn't flash empty.
  const loading = result.key !== key;
  return { places: result.places, loading, error: !loading && result.error, fromCache: !loading && result.fromCache, slow: loading && slowFor === key, reload };
}

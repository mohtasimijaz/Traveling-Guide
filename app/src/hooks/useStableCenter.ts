import { useState } from 'react';
import { haversineM } from '@/lib/geo';
import type { LatLng } from '@/lib/types';

/**
 * The user's position for loading places: stays the same until they have moved `thresholdM`, so live
 * GPS (which moves a few metres every few seconds) doesn't reload lists or searches all the time.
 * Distances on screen still use the exact position.
 */
export function useStableCenter(p: LatLng, thresholdM = 250): LatLng {
  const [center, setCenter] = useState(p);
  if (center !== p && haversineM(center, p) > thresholdM) {
    setCenter(p);
    return p;
  }
  return center;
}

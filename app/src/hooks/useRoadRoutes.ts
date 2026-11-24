import { useEffect, useState } from 'react';
import { roadInfo, routeKey, tripMode, type RoadInfo, type RoadRoute } from '@/lib/route';
import type { LatLng } from '@/lib/types';
import { routes, type Destination } from '@/services/route';

interface Measured {
  key: string;
  byId: Map<string, RoadRoute | null>;
}

const EMPTY: Measured = { key: '', byId: new Map() };

/**
 * Real road distance and time from `from` to each place, measured in one request per list.
 * Returns a lookup by place. While a new measurement runs (for example after the user walked a few
 * metres), the previous road figure stays on screen instead of flashing back to "checking".
 */
export function useRoadRoutes(from: LatLng, places: readonly Destination[]): (place: Destination) => RoadInfo {
  const key = places.map((p) => routeKey(from, p, tripMode(from, p)) + '#' + p.id).join('|');
  const [measured, setMeasured] = useState<Measured>(EMPTY);

  useEffect(() => {
    if (!places.length) return;
    const controller = new AbortController();
    // Each batch shows as soon as it is measured, so the top of the list fills in first.
    const show = (byId: Map<string, RoadRoute | null>) => {
      if (!controller.signal.aborted) setMeasured({ key, byId });
    };
    routes.roadRoutes(from, places, controller.signal, show).then(show);
    return () => controller.abort();
    // `key` encodes the start point and every place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const fresh = measured.key === key ? measured.byId : undefined;
  const older = fresh ? undefined : measured.byId;
  return (place) => {
    if (fresh) return roadInfo(from, place, fresh.has(place.id) ? fresh.get(place.id) : routes.peek(from, place));
    const cached = routes.peek(from, place);
    if (cached) return roadInfo(from, place, cached);
    const before = older?.get(place.id);
    // A road figure from a few metres back is closer to the truth than a straight line.
    return before ? { ...roadInfo(from, place, before), kind: 'road' } : roadInfo(from, place, undefined);
  };
}

/** Road distance and time to one place. */
export function useRoadRoute(from: LatLng, place: Destination | null | undefined): RoadInfo | null {
  const list = place ? [place] : [];
  const lookup = useRoadRoutes(from, list);
  return place ? lookup(place) : null;
}

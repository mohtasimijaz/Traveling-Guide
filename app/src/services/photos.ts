import { fetchJson } from '@/lib/http';
import type { Place } from '@/lib/types';
import { commonsFileUrl, imageFromEntity, wikidataEntityUrl } from '@/lib/wikimedia';
import { hasBackend } from '@/lib/config';
import { listPhotos } from './contributions';

export interface PlacePhoto {
  url: string;
  credit?: string;
}

const cache = new Map<string, PlacePhoto[]>();

/** Photos for a place: approved user/admin uploads first, then a Wikimedia Commons photo. */
export async function photosFor(place: Place): Promise<PlacePhoto[]> {
  const hit = cache.get(place.id);
  if (hit) return hit;
  const out: PlacePhoto[] = [];
  if (place.photoUrl) out.push({ url: place.photoUrl, credit: place.photoCredit });
  if (hasBackend()) {
    try {
      for (const url of await listPhotos(place.id)) out.push({ url, credit: 'Travelling Guide community' });
    } catch {
      // Photos are optional; the illustration is shown instead.
    }
  }
  if (!out.length && place.wikidata) {
    try {
      const json = await fetchJson(wikidataEntityUrl(place.wikidata), { timeoutMs: 8000, retries: 1 });
      const file = imageFromEntity(json, place.wikidata);
      if (file) out.push({ url: commonsFileUrl(file), credit: 'Wikimedia Commons' });
    } catch {
      // Same: no photo is fine.
    }
  }
  cache.set(place.id, out);
  return out;
}

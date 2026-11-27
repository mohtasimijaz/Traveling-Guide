import { applyFilters } from '@/lib/filters';
import { HIDDEN_FROM_HERITAGE } from '@/lib/heritageHidden';
import { placePhotoKey } from '@/lib/photoMatch';
import type { Place } from '@/lib/types';
import { makePlace } from '../test-utils/helpers';

const origin = { lat: 24.8607, lng: 67.0292 };
const at = (over: Partial<Place>): Place => makePlace({ category: 'visit', lat: 24.861, lng: 67.03, ...over });

// Real entries from the database: a home and a business wrongly listed as historic, and real landmarks.
const home = at({ id: 'osm:node/5034003227', name: 'Ashad Home', kind: 'attraction' });
const business = at({ id: [...HIDDEN_FROM_HERITAGE].find((id) => id !== home.id)!, name: 'Faizan Enterprises', kind: 'historic' });
const fort = at({ id: 'osm:way/1', name: 'Rawat Fort', kind: 'attraction' });
const shrine = at({ id: 'osm:node/2', name: 'Shrine', kind: 'historic' });
const park = at({ id: 'osm:way/3', name: 'Shehzad Park', kind: 'park' });
const places = [home, business, fort, shrine, park];
const names = (list: { name: string }[]) => list.map((p) => p.name).sort();

describe('"Landmarks and heritage" leaves out homes and businesses', () => {
  it('the section (a search for heritage) shows landmarks only', () => {
    expect(HIDDEN_FROM_HERITAGE.has(home.id)).toBe(true);
    for (const q of ['heritage', 'landmark', 'historic']) {
      expect(names(applyFilters(places, { category: 'visit', query: q }, origin))).toEqual(['Rawat Fort', 'Shrine']);
    }
  });

  it('they still show in the general Visit list, on the map and in other searches', () => {
    expect(names(applyFilters(places, { category: 'visit' }, origin))).toEqual(['Ashad Home', 'Faizan Enterprises', 'Rawat Fort', 'Shehzad Park', 'Shrine']);
    expect(names(applyFilters(places, { category: 'visit', query: 'Ashad' }, origin))).toEqual(['Ashad Home']);
  });

  it('every place left in the section has a photo of its kind', () => {
    const cases: [string, string, string][] = [
      ['Original Historic GT Road of Sher Shah Suri', 'historic', 'visit_gt_road'],
      ['Ilaco House', 'historic', 'visit_ilaco_house'],
      ['Bahria Icon Tower', 'attraction', 'visit_icon_tower'],
      ['Ranchorline', 'historic', 'visit_haveli'],
      ['Wall of Edhi', 'historic', 'visit_monument'],
      ['Quaid-e-Azam Muhammad Ali Jinnah', 'historic', 'visit_monument'],
      ['Sarang Khan Gakhar', 'attraction', 'visit_tomb'],
      ['Fazal Shah Kalyami', 'historic', 'visit_tomb'],
      ['شیخ غلام محمد (استور)', 'historic', 'visit_tomb'],
      ['Art Council Roundabout', 'historic', 'visit_monument'],
      ['DHA V Gate 1', 'historic', 'visit_gate'],
      ['Yess Chowk', 'historic', 'visit_monument'],
      ['White Lion', 'attraction', 'visit_zoo'],
      ['Shrine', 'historic', 'visit_shrine'],
    ];
    for (const [name, kind, key] of cases) expect([name, placePhotoKey({ category: 'visit', kind, name })]).toEqual([name, key]);
  });
});

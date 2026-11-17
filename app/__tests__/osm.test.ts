import { buildAroundQuery, classify, cleanPhone, osmToPlace, parseOverpass, safeUrl } from '@/lib/osm';

describe('classify', () => {
  it.each([
    [{ amenity: 'restaurant' }, 'eat', 'restaurant'],
    [{ amenity: 'fast_food' }, 'eat', 'fast_food'],
    [{ amenity: 'cafe' }, 'eat', 'cafe'],
    [{ tourism: 'hotel' }, 'stay', 'hotel'],
    [{ tourism: 'guest_house' }, 'stay', 'guest_house'],
    [{ tourism: 'museum' }, 'visit', 'museum'],
    [{ natural: 'beach' }, 'visit', 'beach'],
    [{ leisure: 'park' }, 'visit', 'park'],
    [{ shop: 'mall' }, 'visit', 'mall'],
    [{ historic: 'monument' }, 'visit', 'historic'],
    [{ amenity: 'atm' }, 'need', 'atm'],
    [{ amenity: 'pharmacy' }, 'need', 'pharmacy'],
    [{ amenity: 'place_of_worship' }, 'need', 'place_of_worship'],
    [{ shop: 'mobile_phone' }, 'need', 'mobile_shop'],
  ])('%p → %s/%s', (tags, category, kind) => expect(classify(tags as any)).toEqual({ category, kind }));

  it('prefers sight over prayer for famous mosques tagged as attractions', () => {
    expect(classify({ amenity: 'place_of_worship', tourism: 'attraction' })).toEqual({ category: 'visit', kind: 'attraction' });
  });
  it('treats famous mosques with only a Wikidata entry or heritage listing as sights (Faisal Mosque)', () => {
    expect(classify({ amenity: 'place_of_worship', religion: 'muslim', wikidata: 'Q500983' })).toEqual({ category: 'visit', kind: 'attraction' });
    expect(classify({ amenity: 'place_of_worship', heritage: '2' })).toEqual({ category: 'visit', kind: 'attraction' });
    // Hospitals and banks with Wikidata entries stay essentials.
    expect(classify({ amenity: 'hospital', wikidata: 'Q1' })).toEqual({ category: 'need', kind: 'hospital' });
  });
  it('ignores things the app does not list', () => {
    expect(classify({ highway: 'bus_stop' })).toBeNull();
    expect(classify({ historic: 'no' })).toBeNull();
    expect(classify({})).toBeNull();
  });
});

describe('safeUrl', () => {
  it.each([
    ['https://example.com', 'https://example.com/'],
    ['www.kababjees.com', 'https://www.kababjees.com/'],
    ['http://a.pk/menu; http://b.pk', 'http://a.pk/menu'],
  ])('%s → %s', (raw, url) => expect(safeUrl(raw)).toBe(url));
  it.each(['javascript:alert(1)', 'ftp://x.com', 'localhost', '', undefined, 'data:text/html,<script>'])('rejects %p', (raw) => expect(safeUrl(raw as any)).toBeUndefined());
});

describe('cleanPhone', () => {
  it.each([
    ['+92 21 3456 7890', '+922134567890'],
    ['021-34567890; 0300-1234567', '02134567890'],
    ['(021) 111-222-333', '021111222333'],
  ])('%s → %s', (raw, phone) => expect(cleanPhone(raw)).toBe(phone));
  it.each(['123', 'call us', '', undefined, '1'.repeat(20)])('rejects %p', (raw) => expect(cleanPhone(raw as any)).toBeUndefined());
});

describe('osmToPlace', () => {
  it('builds a full place from rich tags', () => {
    const p = osmToPlace(
      {
        type: 'node',
        id: 42,
        lat: 24.856,
        lon: 67.014,
        tags: {
          amenity: 'restaurant',
          name: 'Waheed Kabab',
          'name:en': 'Waheed Kabab House',
          cuisine: 'barbecue',
          opening_hours: 'Mo-Su 18:00-02:00',
          phone: '+92 21 1234 5678',
          website: 'waheed.pk',
          'addr:street': 'Burns Road',
          'addr:housenumber': '12',
          wikidata: 'Q123',
        },
      },
      () => 'Burns Road'
    )!;
    expect(p).toMatchObject({
      id: 'osm:node/42',
      name: 'Waheed Kabab House',
      category: 'eat',
      area: 'Burns Road',
      address: '12, Burns Road',
      phone: '+922112345678',
      website: 'https://waheed.pk/',
      openingHours: 'Mo-Su 18:00-02:00',
      wikidata: 'Q123',
      priceStatus: 'estimated',
      source: 'osm',
    });
  });
  it('uses way centres and rejects bad wikidata ids', () => {
    const p = osmToPlace({ type: 'way', id: 7, center: { lat: 24.8, lon: 67.0 }, tags: { tourism: 'museum', name: 'Museum', wikidata: 'javascript:1' } })!;
    expect(p.id).toBe('osm:way/7');
    expect(p.lat).toBe(24.8);
    expect(p.wikidata).toBeUndefined();
  });
  it('skips unnamed or unplaced elements and trims very long names', () => {
    expect(osmToPlace({ type: 'node', id: 1, lat: 1, lon: 1, tags: { amenity: 'restaurant' } })).toBeNull();
    expect(osmToPlace({ type: 'node', id: 1, tags: { amenity: 'restaurant', name: 'X' } })).toBeNull();
    expect(osmToPlace({ type: 'node', id: 1, lat: NaN, lon: 1, tags: { amenity: 'restaurant', name: 'X' } })).toBeNull();
    expect(osmToPlace({ type: 'node', id: 1, lat: 24.86, lon: 67.03, tags: { amenity: 'restaurant', name: 'N'.repeat(500) } })!.name).toHaveLength(120);
  });
});

describe('parseOverpass', () => {
  it('survives junk responses', () => {
    expect(parseOverpass(null)).toEqual([]);
    expect(parseOverpass({})).toEqual([]);
    expect(parseOverpass({ elements: 'nope' })).toEqual([]);
    expect(parseOverpass({ elements: [null, 5, { id: 'x' }, { type: 'node', id: 1, lat: 24.86, lon: 67.03, tags: { amenity: 'cafe', name: 'Ok' } }] })).toHaveLength(1);
  });
});

describe('buildAroundQuery', () => {
  it('clamps radius and limit and narrows by category', () => {
    const q = buildAroundQuery({ lat: 24.86, lng: 67.03 }, 99999, 'stay', 0);
    expect(q).toContain('around:10000,24.860000,67.030000');
    expect(q).toContain('out tags center 1;');
    expect(q).toContain('tourism');
    expect(q).not.toContain('amenity"~"^(restaurant');
    expect(buildAroundQuery({ lat: 24.86, lng: 67.03 }, 5)).toContain('around:100,');
  });
});

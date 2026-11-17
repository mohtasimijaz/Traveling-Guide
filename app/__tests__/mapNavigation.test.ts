import { buildMapHtml, MAX_PINS, pinColor, PIN_COLORS, safeJson, toPins, truncate } from '@/lib/mapHtml';
import { googleMapsDirectionsUrl, googleMapsPlaceUrl, shareMessage, telUrl } from '@/lib/navigation';
import { makePlace } from '../test-utils/helpers';

describe('safeJson (map data comes from user-editable OpenStreetMap)', () => {
  it('cannot break out of a script tag', () => {
    const evil = { name: '</script><script>alert(1)</script>', amp: 'a&b', sep: `x${String.fromCharCode(0x2028)}y${String.fromCharCode(0x2029)}z` };
    const s = safeJson(evil);
    expect(s).not.toContain('</script');
    expect(s).not.toContain('<');
    expect(s).not.toContain('&');
    expect(s.includes(String.fromCharCode(0x2028)) || s.includes(String.fromCharCode(0x2029))).toBe(false);
    expect(JSON.parse(s)).toEqual(evil);
  });
});

describe('buildMapHtml', () => {
  const html = buildMapHtml({
    center: { lat: 24.86, lng: 67.03 },
    pins: [{ id: 'x', lat: 24.86, lng: 67.03, label: '</script><img src=x onerror=alert(1)>', color: 'red;background:url(x)' }],
  });
  it('embeds evil labels safely and builds markers with textContent', () => {
    expect(html.match(/<\/script>/g)?.length).toBe(1); // only the page's own closing tag
    expect(html).toContain('pin.textContent');
    expect(html).not.toContain('innerHTML');
  });
  it('only accepts hex colours for pins', () => {
    expect(html).toContain('/^#[0-9a-fA-F]{6}$/.test(p.color)');
  });
  it('loads a pinned MapLibre version and the free OpenFreeMap style', () => {
    expect(html).toMatch(/maplibre-gl@\d+\.\d+\.\d+/);
    expect(html).toContain('tiles.openfreemap.org');
    expect(html).toContain("send({ type: 'ready' })");
  });
});

describe('pins', () => {
  it('colours pins by budget and type', () => {
    expect(pinColor(makePlace({ priceBand: 1 }))).toBe(PIN_COLORS.band1);
    expect(pinColor(makePlace({ priceBand: 2 }))).toBe(PIN_COLORS.band2);
    expect(pinColor(makePlace({ priceBand: 4 }))).toBe(PIN_COLORS.band3);
    expect(pinColor(makePlace({ free: true, category: 'visit' }))).toBe(PIN_COLORS.free);
    expect(pinColor(makePlace({ priceBand: undefined }))).toBe(PIN_COLORS.unknown);
    expect(pinColor(makePlace({ category: 'need' }))).toBe(PIN_COLORS.need);
  });
  it('labels pins with prices or a short name, capped in number', () => {
    const many = Array.from({ length: 400 }, (_, i) => makePlace({ id: String(i), priceBand: undefined, name: `A very long place name number ${i}` }));
    const pins = toPins(many);
    expect(pins).toHaveLength(MAX_PINS);
    expect(Array.from(pins[0].label).length).toBeLessThanOrEqual(16);
    expect(toPins([makePlace({ priceBand: 1 })])[0].label).toBe('Under 1k');
  });
  it('truncates by characters, not bytes (Urdu safe)', () => {
    expect(truncate('کراچی بریانی سینٹر', 6)).toBe('کراچی…');
    expect(truncate('short', 10)).toBe('short');
  });
});

describe('navigation links', () => {
  it('opens Google Maps directions in the right mode', () => {
    expect(googleMapsDirectionsUrl({ lat: 24.8607, lng: 67.0292 })).toBe('https://www.google.com/maps/dir/?api=1&destination=24.860700,67.029200&travelmode=driving');
    expect(googleMapsDirectionsUrl({ lat: 24.8607, lng: 67.0292 }, 'walk')).toContain('travelmode=walking');
    expect(googleMapsPlaceUrl({ lat: 1, lng: 2 })).toBe('https://www.google.com/maps/search/?api=1&query=1.000000,2.000000');
  });
  it('builds dialable phone links and share text', () => {
    expect(telUrl('+92 (21) 1234-5678')).toBe('tel:+922112345678');
    expect(shareMessage(makePlace({ address: '12 Burns Road' }))).toBe('Saddar Biryani Corner\n12 Burns Road\nhttps://www.google.com/maps/search/?api=1&query=24.860700,67.029200');
    expect(shareMessage(makePlace({ address: undefined, area: undefined })).split('\n')).toHaveLength(2);
  });
});

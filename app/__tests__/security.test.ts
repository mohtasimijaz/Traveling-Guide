// Protections from the 26 Nov 2026 security audit.
import { buildMapHtml, MAPLIBRE_CSS_SRI, MAPLIBRE_JS_SRI, MAPLIBRE_VERSION } from '@/lib/mapHtml';
import { rowToPlace } from '@/lib/rows';

const row = (website: string | null) => ({ id: 'p1', name: 'Cafe', category: 'eat', kind: 'cafe', lat: 24.86, lng: 67.03, website });

describe('place websites from the database', () => {
  it.each([
    'javascript:alert(document.cookie)',
    'JaVaScRiPt:alert(1)',
    'intent://scan/#Intent;scheme=zxing;end',
    'file:///data/data/com.karachiguide.app/files',
    'data:text/html,<script>alert(1)</script>',
    'tel:+92300',
    'not a link',
  ])('drops %s', (bad) => {
    expect(rowToPlace(row(bad) as any)!.website).toBeUndefined();
  });

  it('keeps real web addresses, adding https:// where missing', () => {
    expect(rowToPlace(row('https://example.pk/menu') as any)!.website).toBe('https://example.pk/menu');
    expect(rowToPlace(row('www.savourfoods.com.pk') as any)!.website).toBe('https://www.savourfoods.com.pk/');
    expect(rowToPlace(row(null) as any)!.website).toBeUndefined();
  });
});

describe('the map page only runs the exact map library it was built for', () => {
  const html = buildMapHtml({ center: { lat: 24.86, lng: 67.03 }, pins: [] });

  it('checks the fingerprint of the library and its stylesheet', () => {
    expect(MAPLIBRE_VERSION).toBe('4.7.1'); // the fingerprints below belong to this version
    expect(html).toContain(`integrity="${MAPLIBRE_CSS_SRI}" crossorigin="anonymous"`);
    expect(html).toContain(`s.integrity = '${MAPLIBRE_JS_SRI}';`);
    expect(html).toContain("s.crossOrigin = 'anonymous';");
    expect(MAPLIBRE_JS_SRI).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
    expect(MAPLIBRE_CSS_SRI).toMatch(/^sha384-[A-Za-z0-9+/]{64}$/);
  });

  it('place names cannot break out of the page script', () => {
    const evil = buildMapHtml({
      center: { lat: 24.86, lng: 67.03 },
      pins: [{ id: 'x', lat: 24.86, lng: 67.03, label: '</script><img src=x onerror=alert(1)>', color: '#000' } as any],
    });
    expect(evil).not.toContain('</script><img');
    expect(evil).not.toContain('onerror=alert(1)>');
  });
});

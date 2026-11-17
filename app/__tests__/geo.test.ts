import { boundingBox, estimateMinutes, formatDistance, formatMinutes, haversineM, isValidLatLng, suggestedMode } from '@/lib/geo';
import { DEFAULT_LOCATION, findArea, isInKarachi, KARACHI_AREAS, localAreaName, nearestArea } from '@/lib/regions';

const SADDAR = { lat: 24.8607, lng: 67.0292 };
const CLIFTON = { lat: 24.8138, lng: 67.03 };

describe('haversineM', () => {
  it('is zero for the same point and symmetric', () => {
    expect(haversineM(SADDAR, SADDAR)).toBe(0);
    expect(haversineM(SADDAR, CLIFTON)).toBeCloseTo(haversineM(CLIFTON, SADDAR), 6);
  });
  it('measures Saddar to Clifton at about 5.2 km', () => {
    expect(haversineM(SADDAR, CLIFTON)).toBeGreaterThan(5100);
    expect(haversineM(SADDAR, CLIFTON)).toBeLessThan(5300);
  });
  it('handles antipodes without NaN', () => {
    expect(Number.isFinite(haversineM({ lat: 0, lng: 0 }, { lat: 0, lng: 180 }))).toBe(true);
  });
});

describe('boundingBox', () => {
  it('contains every point within the radius', () => {
    const b = boundingBox(SADDAR, 3000);
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = (deg * Math.PI) / 180;
      const p = { lat: SADDAR.lat + (2990 / 111320) * Math.cos(rad), lng: SADDAR.lng + (2990 / (111320 * Math.cos((SADDAR.lat * Math.PI) / 180))) * Math.sin(rad) };
      expect(p.lat).toBeGreaterThanOrEqual(b.south);
      expect(p.lat).toBeLessThanOrEqual(b.north);
      expect(p.lng).toBeGreaterThanOrEqual(b.west);
      expect(p.lng).toBeLessThanOrEqual(b.east);
    }
  });
});

describe('formatting', () => {
  it.each([
    [0, '10 m'],
    [4, '10 m'],
    [123, '120 m'],
    [949, '950 m'],
    [994, '990 m'],
    [950, '950 m'],
    [995, '1.0 km'],
    [1050, '1.1 km'],
    [1234, '1.2 km'],
    [9999, '10 km'],
    [9940, '9.9 km'],
    [12345, '12 km'],
  ])('formatDistance(%d) = %s', (m, s) => expect(formatDistance(m)).toBe(s));

  it('returns empty text for invalid distances', () => {
    expect(formatDistance(NaN)).toBe('');
    expect(formatDistance(-5)).toBe('');
  });

  it.each([
    [5, '5 min'],
    [60, '1 h'],
    [75, '1 h 15 min'],
  ])('formatMinutes(%d) = %s', (m, s) => expect(formatMinutes(m)).toBe(s));
});

describe('travel estimates', () => {
  it('walks short trips and drives long ones', () => {
    expect(suggestedMode(800)).toBe('walk');
    expect(suggestedMode(1500)).toBe('walk');
    expect(suggestedMode(1501)).toBe('drive');
  });
  it('gives plausible Karachi times', () => {
    expect(estimateMinutes(600, 'walk')).toBe(10);
    expect(estimateMinutes(5000, 'drive')).toBeGreaterThanOrEqual(20);
    expect(estimateMinutes(5000, 'drive')).toBeLessThanOrEqual(25);
    expect(estimateMinutes(0, 'walk')).toBe(1);
    expect(estimateMinutes(NaN, 'drive')).toBe(1);
  });
  it('is monotonic in distance', () => {
    let prev = 0;
    for (let m = 100; m < 30000; m += 250) {
      const t = estimateMinutes(m, 'drive');
      expect(t).toBeGreaterThanOrEqual(prev);
      prev = t;
    }
  });
});

describe('isValidLatLng', () => {
  it('rejects junk', () => {
    expect(isValidLatLng(SADDAR)).toBe(true);
    expect(isValidLatLng(null)).toBe(false);
    expect(isValidLatLng({ lat: NaN, lng: 1 })).toBe(false);
    expect(isValidLatLng({ lat: 91, lng: 1 })).toBe(false);
    expect(isValidLatLng({ lat: 1 } as any)).toBe(false);
  });
});

describe('Karachi areas', () => {
  it('every listed area is inside the Karachi box and has an Urdu name', () => {
    for (const a of KARACHI_AREAS) {
      expect(isInKarachi(a)).toBe(true);
      expect(a.nameUr.length).toBeGreaterThan(1);
    }
    expect(new Set(KARACHI_AREAS.map((a) => a.name)).size).toBe(KARACHI_AREAS.length);
  });
  it('finds areas by name and nearest point', () => {
    expect(findArea('clifton')?.name).toBe('Clifton');
    expect(findArea('  DHA ')?.name).toBe('DHA');
    expect(findArea('Lahore')).toBeUndefined();
    expect(findArea(undefined)).toBeUndefined();
    expect(nearestArea({ lat: 24.9008, lng: 67.1681 })?.name).toBe('Jinnah Airport');
    expect(DEFAULT_LOCATION.name).toBe('Saddar');
  });
  it('translates known area names to Urdu', () => {
    expect(localAreaName('Clifton', 'ur')).toBe('کلفٹن');
    expect(localAreaName('Clifton', 'en')).toBe('Clifton');
    expect(localAreaName('Ayesha Manzil', 'ur')).toBe('Ayesha Manzil');
    expect(localAreaName(undefined, 'ur')).toBe('');
  });
  it('knows Lahore is not Karachi', () => {
    expect(isInKarachi({ lat: 31.52, lng: 74.35 })).toBe(false);
  });
});

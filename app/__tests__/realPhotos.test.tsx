import { fireEvent, screen } from '@testing-library/react-native';
import React from 'react';
import { PlaceImage } from '@/components/PlaceBits';
import { photoSources } from '@/components/RealPhoto';
import { REAL_PHOTOS } from '@/lib/realPhotos';
import { makePlace, renderWithApp } from '../test-utils/helpers';

// The app has no Node type definitions; these tests only need a few file functions.
declare const require: (m: string) => any;
declare const __dirname: string;
const { readdirSync, statSync } = require('fs') as { readdirSync: (p: string) => string[]; statSync: (p: string) => { size: number } };
const { join } = require('path') as { join: (...p: string[]) => string };

const BLOCKED = 'https://commons.wikimedia.org/wiki/Special:FilePath/A_Pakistani_Gate.jpg?width=1000';

describe('real photos of places', () => {
  it('key places carry their real photo inside the app, each credited with an open licence', () => {
    const entries = Object.entries(REAL_PHOTOS);
    expect(entries.length).toBeGreaterThanOrEqual(30);
    for (const [, c] of entries) {
      expect(c.image).toBeTruthy();
      expect(c.creator.trim().length).toBeGreaterThan(1);
      expect(c.license).toMatch(/^(CC0 1\.0|CC BY(-SA)? [\d.]+|Public domain|Free Art License 1\.3)$/);
      expect(c.source).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    }
    const dir = join(__dirname, '..', 'assets', 'real');
    const files = readdirSync(dir);
    expect(files.length).toBe(entries.length);
    const total = files.reduce((a, f) => a + statSync(join(dir, f)).size, 0);
    expect(total).toBeLessThan(3 * 1024 * 1024);
  });

  it('loads a key place from the app first, then Wikimedia\'s file server, never the blocked address', () => {
    const sources = photoSources(BLOCKED);
    expect(sources[0]).toBe(REAL_PHOTOS['A_Pakistani_Gate.jpg'].image); // the copy inside the app
    const links = sources.slice(1).map((s) => (s as { uri: string }).uri);
    expect(links).toHaveLength(2);
    for (const l of links) expect(l).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
    // A Commons photo not shipped in the app still avoids the blocked address.
    const other = photoSources('https://commons.wikimedia.org/wiki/Special:FilePath/Some_Other_Photo.jpg?width=1000');
    expect(other.every((s) => typeof s === 'object' && s.uri.startsWith('https://upload.wikimedia.org/'))).toBe(true);
  });

  it('shows the sample photo instead of a blank box when a real photo cannot load at all', async () => {
    const place = makePlace({ category: 'visit', kind: 'museum', name: 'Some Museum', photoUrl: 'https://commons.wikimedia.org/wiki/Special:FilePath/Some_Other_Photo.jpg?width=1000' });
    await renderWithApp(<PlaceImage place={place} width={96} height={104} />);
    // Resized copy fails, then the original fails: the museum sample photo appears.
    await fireEvent(screen.getByTestId('real-photo-0', { includeHiddenElements: true }), 'error', { nativeEvent: { error: 'blocked' } });
    await fireEvent(screen.getByTestId('real-photo-1', { includeHiddenElements: true }), 'error', { nativeEvent: { error: 'blocked' } });
    expect(screen.getByTestId('sample-photo-visit_museum')).toBeTruthy();
  });

  it('keeps showing a real photo that loads', async () => {
    const place = makePlace({ category: 'visit', kind: 'museum', name: 'Lok Virsa', photoUrl: BLOCKED });
    await renderWithApp(<PlaceImage place={place} width={96} height={104} />);
    expect(screen.getByTestId('real-photo-0', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('sample-photo-visit_museum')).toBeNull();
  });
});

import { act, fireEvent, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';
import MapScreen from '@/app/(tabs)/map';
import { buildMapHtml } from '@/lib/mapHtml';
import { makePlace, renderWithApp } from '../test-utils/helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, useLocalSearchParams: jest.fn(() => ({})) }));
jest.mock('@/services/places', () => ({ placesService: { nearby: jest.fn(), search: jest.fn(async () => []) } }));

// The real map is a WebView; this stand-in records what the screen tells it and lets tests "tap" pins.
const mockMap = { setPins: jest.fn(), select: jest.fn(), center: jest.fn(), setUser: jest.fn(), setBottomInset: jest.fn() };
let mockProps: { onSelect?: (id: string | null) => void; onReady?: () => void } = {};
jest.mock('@/components/MapView', () => {
  // Mock factories run before imports, so they load modules with require.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const React = require('react');
  const { View } = require('react-native');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const MapView = React.forwardRef(function MapView(props: object, ref: unknown) {
    mockProps = props;
    React.useImperativeHandle(ref, () => mockMap);
    return React.createElement(View, { testID: 'map' });
  });
  return { MapView };
});

const { placesService } = jest.requireMock('@/services/places');
const HERE = { lat: 33.596, lng: 73.053 };

beforeEach(() => {
  jest.clearAllMocks();
  placesService.nearby.mockResolvedValue({ places: [makePlace({ id: 'askari', name: 'Askari Bank', category: 'need', kind: 'bank', ...HERE, lat: HERE.lat + 0.002 })], fromCache: false });
});

async function openMap() {
  const r = await renderWithApp(<MapScreen />, { location: { coords: HERE, label: 'Saddar', region: 'twin', city: 'rawalpindi', source: 'gps', permission: 'granted' } });
  await act(async () => mockProps.onReady?.());
  return r;
}

describe('map layout keeps every pin tappable', () => {
  it('puts the search and filters in a header above the map, not on top of it', async () => {
    await openMap();
    const header = screen.getByTestId('map-header');
    const area = screen.getByTestId('map-area');
    // The map sits inside its own area, after the header, so it starts below the notch and the controls.
    expect(area).toContainElement(screen.getByTestId('map'));
    expect(header).not.toContainElement(screen.getByTestId('map'));
    expect(StyleSheet.flatten(header.props.style).position).not.toBe('absolute');
    expect(StyleSheet.flatten(header.props.style).paddingTop).toBeGreaterThanOrEqual(12);
  });

  it('ends the map above the floating menu bar', async () => {
    await openMap();
    const style = StyleSheet.flatten(screen.getByTestId('map-area').props.style);
    // 68 px menu bar + its offset from the bottom + a small gap.
    expect(style.marginBottom).toBeGreaterThanOrEqual(68 + 12);
    expect(style.flex).toBe(1);
  });

  it('keeps a tapped pin above the place card, and resets when the card closes', async () => {
    await openMap();
    expect(mockMap.setBottomInset).toHaveBeenLastCalledWith(0);
    await act(async () => mockProps.onSelect?.('askari'));
    const sheet = screen.getByTestId('map-sheet');
    await act(async () => fireEvent(sheet, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 200 } } }));
    const inset = mockMap.setBottomInset.mock.calls.at(-1)![0];
    expect(inset).toBeGreaterThan(150);
    expect(mockMap.select).toHaveBeenLastCalledWith('askari');
    await act(async () => mockProps.onSelect?.(null));
    expect(mockMap.setBottomInset).toHaveBeenLastCalledWith(0);
    expect(screen.queryByTestId('map-sheet')).toBeNull();
  });

  it('shows the selected place card with its actions', async () => {
    await openMap();
    await act(async () => mockProps.onSelect?.('askari'));
    expect(screen.getByText('Askari Bank')).toBeTruthy();
    expect(screen.getByTestId('map-navigate')).toBeTruthy();
    expect(screen.getByTestId('map-details')).toBeTruthy();
  });
});

describe('map page', () => {
  it('understands the bottom-inset message and keeps it within sensible limits', () => {
    const html = buildMapHtml({ center: HERE, pins: [] });
    expect(html).toContain("msg.type === 'inset'");
    expect(html).toContain('map.setPadding');
    expect(html).toContain('Math.min(Number(msg.bottom) || 0, 600)');
  });
});

describe('pins stay on their places', () => {
  // MapLibre positions a marker by setting `transform` on the element it is given. A CSS animation or
  // scale on that same element overrides it, which piled every pin into the map's top-left corner.
  const html = buildMapHtml({ center: HERE, pins: [] });
  const rule = (selector: string) => html.match(new RegExp(`(^|\n)${selector.replace(/[.]/g, '\.')}\{([^}]*)\}`))?.[2] ?? '';

  it('never animates or transforms the element MapLibre moves', () => {
    expect(html).toContain("el.className = 'pin-wrap'");
    expect(html).toContain("element: el, anchor: 'bottom'");
    for (const sel of ['.pin-wrap', '.pin-wrap.sel']) {
      expect(rule(sel)).not.toMatch(/transform|animation/);
    }
  });

  it('keeps the drop-in animation and the selected look on the inner pin', () => {
    expect(rule('.pin')).toContain('animation:drop');
    expect(html).toContain('.pin-wrap.sel .pin{');
    expect(html).toContain("pin.className = 'pin'");
    expect(html).toContain('el.appendChild(pin)');
  });
});

describe('Google places and the map', () => {
  it('keeps Google places off this map (Google allows them on its own map only), but in the data', async () => {
    const own = makePlace({ id: 'own', name: 'Askari Bank', category: 'need', kind: 'bank', ...HERE });
    const fromGoogle = makePlace({ id: 'google:ChIJx', name: 'Corner Pharmacy', category: 'need', kind: 'pharmacy', source: 'google', googleId: 'ChIJx', ...HERE });
    placesService.nearby.mockResolvedValue({ places: [own, fromGoogle], fromCache: false });
    await openMap();
    await act(async () => {});
    const pins = mockMap.setPins.mock.calls.at(-1)![0] as { id: string }[];
    expect(pins.map((p) => p.id)).toEqual(['own']);
  });
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import Profile from '@/app/(tabs)/profile';
import { AppProvider, useApp } from '@/state/AppContext';
import { applyScheme, colors, currentScheme, resolveScheme, themed } from '@/theme';
import { renderWithApp } from '../test-utils/helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));
jest.mock('@/services/supabase', () => ({ getSupabase: jest.fn(() => null) }));
jest.mock('@/services/location', () => ({
  getPermission: jest.fn(async () => 'denied'),
  requestPermission: jest.fn(async () => 'denied'),
  currentPosition: jest.fn(async () => null),
  lastKnownPosition: jest.fn(async () => null),
  watchPosition: jest.fn(async () => () => {}),
  areaLabel: jest.fn(async () => ({ area: 'F-7', exact: true })),
  approximateOnly: jest.fn(async () => false),
}));
jest.mock('@/services/tracking', () => ({
  getDeviceId: jest.fn(async () => 'device-1'),
  tracker: { setContext: jest.fn(), restore: jest.fn(async () => {}), start: jest.fn(), stop: jest.fn(), track: jest.fn(), flush: jest.fn(async () => {}) },
}));

afterEach(() => applyScheme('light'));

describe('theme colours', () => {
  it('"Same as phone" follows the phone; Light and Dark ignore it; an unknown saved value follows the phone', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
    expect(resolveScheme('purple' as never, 'dark')).toBe('dark');
  });

  it('switches every colour, while text on photos and dark panels stays light', () => {
    applyScheme('light');
    const lightPage = colors.sand;
    const lightCard = colors.card;
    const lightText = colors.ink;
    applyScheme('dark');
    expect(colors.sand).not.toBe(lightPage);
    expect(colors.card).not.toBe(lightCard);
    expect(colors.ink).not.toBe(lightText);
    // Fixed colours do not change.
    expect(colors.white).toBe('#FFFFFF');
    expect(colors.cream).toBe('#F7F3EC');
    expect(colors.night).toBe('#0B1F2A');
  });

  it('style sheets are rebuilt for the theme in use', () => {
    const styles = themed(() => StyleSheet.create({ page: { backgroundColor: colors.sand } }));
    applyScheme('light');
    const light = styles.page.backgroundColor;
    applyScheme('dark');
    expect(styles.page.backgroundColor).not.toBe(light);
    applyScheme('light');
    expect(styles.page.backgroundColor).toBe(light);
    // Spreading and listing keys work too (used for the shared input style).
    expect(Object.keys(styles)).toEqual(['page']);
    expect({ ...styles }.page).toBeTruthy();
  });

  it('text stays readable in both themes', () => {
    const lum = (hex: string) => {
      const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const contrast = (a: string, b: string) => {
      const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
      return (x + 0.05) / (y + 0.05);
    };
    for (const scheme of ['light', 'dark'] as const) {
      applyScheme(scheme);
      for (const bg of [colors.sand, colors.card]) {
        expect(contrast(colors.ink, bg)).toBeGreaterThan(7);
        expect(contrast(colors.muted, bg)).toBeGreaterThan(4.5);
        expect(contrast(colors.text2, bg)).toBeGreaterThan(4.5);
      }
      expect(contrast(colors.white, colors.sea)).toBeGreaterThan(4.5);
      expect(contrast(colors.cream, colors.inkBg)).toBeGreaterThan(7);
      expect(contrast(colors.okText, colors.okTint)).toBeGreaterThan(4.5);
      expect(contrast(colors.estText, colors.estTint)).toBeGreaterThan(4.5);
    }
  });
});

describe('Theme setting in Profile', () => {
  it('shows the current choice and saves a new one from the sheet', async () => {
    const { app } = await renderWithApp(<Profile />);
    expect(screen.getByText('Theme')).toBeTruthy();
    expect(screen.getAllByText('Same as phone').length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByTestId('theme-row'));
    expect(screen.getByTestId('theme-system').props.accessibilityState).toEqual({ checked: true });
    await fireEvent.press(screen.getByTestId('theme-dark'));
    expect(app.setThemeMode).toHaveBeenCalledWith('dark');
  });

  it('labels a fixed theme', async () => {
    await renderWithApp(<Profile />, { themeMode: 'dark', scheme: 'dark' });
    expect(screen.getAllByText('Dark').length).toBeGreaterThan(0);
  });
});

function Probe() {
  const { themeMode, scheme, setThemeMode, ready } = useApp();
  return (
    <>
      <Text testID="theme">{`${ready}|${themeMode}|${scheme}|${colors.sand}`}</Text>
      <Text testID="dark" onPress={() => setThemeMode('dark')} />
      <Text testID="light" onPress={() => setThemeMode('light')} />
    </>
  );
}

describe('theme in the app', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('switches at once, re-renders with the new colours, and remembers the choice', async () => {
    const s = await render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );
    await waitFor(() => expect(s.getByTestId('theme').props.children).toMatch(/^true\|system\|light\|/));
    const lightPage = colors.sand;
    await act(async () => fireEvent.press(s.getByTestId('dark')));
    expect(s.getByTestId('theme').props.children).toBe(`true|dark|dark|${colors.sand}`);
    expect(colors.sand).not.toBe(lightPage);
    expect(currentScheme()).toBe('dark');
    await waitFor(async () => expect(JSON.parse((await AsyncStorage.getItem('kg.settings.v1')) ?? '{}').theme).toBe('dark'));
    await s.unmount();

    // Next start: the saved theme is used.
    applyScheme('light');
    const again = await render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );
    await waitFor(() => expect(again.getByTestId('theme').props.children).toMatch(/^true\|dark\|dark\|/));
    await act(async () => fireEvent.press(again.getByTestId('light')));
    expect(again.getByTestId('theme').props.children).toBe(`true|light|light|${lightPage}`);
  });

  it('ignores a damaged saved theme', async () => {
    await AsyncStorage.setItem('kg.settings.v1', JSON.stringify({ lang: 'en', onboarded: true, consent: false, theme: 42 }));
    const s = await render(
      <AppProvider>
        <Probe />
      </AppProvider>
    );
    await waitFor(() => expect(s.getByTestId('theme').props.children).toMatch(/^true\|42\|light\|/));
  });
});

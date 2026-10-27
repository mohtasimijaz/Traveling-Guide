import { fireEvent, screen } from '@testing-library/react-native';
import React from 'react';
import { activeTab, FloatingTabBar } from '@/components/TabBar';
import { renderWithApp } from '../test-utils/helpers';

jest.mock('expo-router', () => ({ router: { navigate: jest.fn() }, usePathname: jest.fn(() => '/') }));
const { router, usePathname } = jest.requireMock('expo-router');

beforeEach(() => jest.clearAllMocks());

describe('FloatingTabBar (regression: tapping a tab crashed on a real phone)', () => {
  it('navigates to every other tab without needing React Navigation props', async () => {
    await renderWithApp(<FloatingTabBar />);
    await fireEvent.press(screen.getByTestId('tab-map'));
    await fireEvent.press(screen.getByTestId('tab-saved'));
    await fireEvent.press(screen.getByTestId('tab-profile'));
    expect(router.navigate.mock.calls.map((c: string[]) => c[0])).toEqual(['/map', '/saved', '/profile']);
  });

  it('does nothing when the current tab is tapped, and highlights it', async () => {
    usePathname.mockReturnValue('/map');
    await renderWithApp(<FloatingTabBar />);
    await fireEvent.press(screen.getByTestId('tab-map'));
    expect(router.navigate).not.toHaveBeenCalled();
    expect(screen.getByTestId('tab-map').props.accessibilityState).toMatchObject({ selected: true });
    expect(screen.getByText('Map')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('tab-index'));
    expect(router.navigate).toHaveBeenCalledWith('/');
  });

  it('works out the active tab from the address', () => {
    expect(activeTab('/')).toBe('index');
    expect(activeTab('/map')).toBe('map');
    expect(activeTab('/saved')).toBe('saved');
    expect(activeTab('/profile/anything')).toBe('profile');
    expect(activeTab('/search')).toBe('index');
    expect(activeTab('')).toBe('index');
  });
});

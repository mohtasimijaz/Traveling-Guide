import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { BudgetChips, CategoryTiles } from '@/components/Controls';
import { ContributeSheet } from '@/components/ContributeSheets';
import { HoursLine, PriceBadge } from '@/components/PlaceBits';
import { PlaceRow } from '@/components/PlaceCards';
import { makePlace, renderWithApp } from '../test-utils/helpers';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), back: jest.fn() } }));
jest.mock('@/lib/config', () => ({ hasBackend: jest.fn(() => false), config: { supabaseUrl: '', supabaseAnonKey: '', overpassEndpoints: [], photonUrl: '' } }));
jest.mock('@/services/contributions', () => {
  class NotSignedInError extends Error {}
  return { NotSignedInError, reportPrice: jest.fn(async () => {}), ratePlace: jest.fn(async () => {}), reportProblem: jest.fn(async () => {}), uploadPlacePhoto: jest.fn(async () => {}) };
});

const { hasBackend } = jest.requireMock('@/lib/config');
const contributions = jest.requireMock('@/services/contributions');
const { router } = jest.requireMock('expo-router');

describe('PriceBadge', () => {
  it('shows confirmed, estimated and unknown prices differently', async () => {
    await renderWithApp(<PriceBadge place={makePlace({ priceMin: 800, priceMax: 1000, priceStatus: 'confirmed' })} />);
    expect(screen.getByTestId('price-badge-confirmed')).toBeTruthy();
    expect(screen.getByText('Rs 800–1,000 · confirmed')).toBeTruthy();
  });
  it('labels estimates', async () => {
    await renderWithApp(<PriceBadge place={makePlace({ priceBand: 1 })} />);
    expect(screen.getByText('Under Rs 1,000 · estimated')).toBeTruthy();
  });
  it('invites a report when the price is unknown', async () => {
    await renderWithApp(<PriceBadge place={makePlace({ priceBand: undefined, priceStatus: 'unknown' })} />);
    expect(screen.getByText('Price not reported yet')).toBeTruthy();
  });
  it('is hidden for essentials like ATMs', async () => {
    await renderWithApp(<PriceBadge place={makePlace({ category: 'need', priceBand: undefined })} />);
    expect(screen.queryByTestId(/price-badge/)).toBeNull();
  });
  it('speaks Urdu', async () => {
    await renderWithApp(<PriceBadge place={makePlace({ priceBand: undefined, priceStatus: 'unknown' })} />, { lang: 'ur' });
    expect(screen.getByText('ابھی قیمت معلوم نہیں')).toBeTruthy();
  });
});

describe('HoursLine', () => {
  it('shows live status or "hours not known"', async () => {
    await renderWithApp(<HoursLine place={makePlace({ openingHours: 'Mo-Su 12:00-23:00' })} now={new Date(2026, 9, 26, 14)} />);
    expect(screen.getByText('Open till 11:00 pm')).toBeTruthy();
    await renderWithApp(<HoursLine place={makePlace({ openingHours: undefined })} />);
    expect(screen.getByText('Hours not known')).toBeTruthy();
  });
});

describe('PlaceRow', () => {
  it('shows name, type, distance, walking time and opens details', async () => {
    await renderWithApp(<PlaceRow place={makePlace()} trip={{ kind: 'road', distanceM: 1040, minutes: 14, mode: 'walk' }} />);
    expect(screen.getByText('Saddar Biryani Corner')).toBeTruthy();
    expect(screen.getByText('Biryani · Saddar')).toBeTruthy();
    expect(screen.getByText('1.0 km · 14 min walk')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('place-row-osm:node/1'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/place/[id]', params: { id: 'osm:node/1' } });
  });
});

describe('distance text', () => {
  it('says when the road is being measured and marks a straight-line fallback', async () => {
    await renderWithApp(<PlaceRow place={makePlace()} trip={{ kind: 'loading', distanceM: 600, minutes: 10, mode: 'walk' }} />);
    expect(screen.getByText('Checking road distance…')).toBeTruthy();
    await renderWithApp(<PlaceRow place={makePlace()} trip={{ kind: 'straight', distanceM: 600, minutes: 10, mode: 'walk' }} />);
    expect(screen.getByText('600 m (straight line) · ~10 min walk')).toBeTruthy();
  });
});

describe('CategoryTiles and BudgetChips', () => {
  it('reports the chosen category', async () => {
    const onSelect = jest.fn();
    await renderWithApp(<CategoryTiles selected="eat" onSelect={onSelect} />);
    await fireEvent.press(screen.getByTestId('category-stay'));
    expect(onSelect).toHaveBeenCalledWith('stay');
    expect(screen.getByTestId('category-eat').props.accessibilityState).toMatchObject({ selected: true });
  });
  it('toggles budget bands and clears with "Any budget"', async () => {
    const seen: (number | undefined)[] = [];
    function Controlled() {
      const [value, setValue] = React.useState<1 | 2 | 3 | 4 | undefined>();
      return <BudgetChips category="eat" value={value} onChange={(b) => { seen.push(b); setValue(b); }} />;
    }
    await renderWithApp(<Controlled />);
    await fireEvent.press(screen.getByTestId('budget-2'));
    expect(screen.getByTestId('budget-2').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('budget-2'));
    expect(screen.getByTestId('budget-any').props.accessibilityState).toMatchObject({ selected: true });
    await fireEvent.press(screen.getByTestId('budget-3'));
    await fireEvent.press(screen.getByTestId('budget-any'));
    expect(seen).toEqual([2, undefined, 3, undefined]);
    expect(screen.getByText('Rs 1,000–2,500')).toBeTruthy();
  });
  it('shows nightly bands for stays', async () => {
    await renderWithApp(<BudgetChips category="stay" value={undefined} onChange={() => {}} />);
    expect(screen.getByText('Under Rs 6,000')).toBeTruthy();
  });
});

describe('ContributeSheet', () => {
  beforeEach(() => jest.clearAllMocks());

  it('explains that the server is needed when there is no backend', async () => {
    hasBackend.mockReturnValue(false);
    await renderWithApp(<ContributeSheet kind="price" place={makePlace()} onClose={() => {}} />);
    expect(screen.getByTestId('contribute-blocked')).toHaveTextContent(/server is connected/);
  });

  it('asks visitors to sign in first', async () => {
    hasBackend.mockReturnValue(true);
    await renderWithApp(<ContributeSheet kind="price" place={makePlace()} onClose={() => {}} />, { session: null });
    await fireEvent.press(screen.getByText('Sign in'));
    expect(router.push).toHaveBeenCalledWith('/login');
  });

  it.each([
    ['', 'Enter an amount'],
    ['abc', 'Use numbers only'],
    ['10', 'That seems too low'],
    ['99999999', 'That seems too high'],
  ])('rejects price %p with "%s"', async (input, message) => {
    hasBackend.mockReturnValue(true);
    await renderWithApp(<ContributeSheet kind="price" place={makePlace()} onClose={() => {}} />, { session: { userId: 'u1' } });
    await fireEvent.changeText(screen.getByTestId('amount-input'), input);
    await fireEvent.press(screen.getByTestId('submit-price'));
    expect(screen.getByTestId('form-error')).toHaveTextContent(message);
    expect(contributions.reportPrice).not.toHaveBeenCalled();
  });

  it('submits a valid price, tracks it and thanks the user', async () => {
    hasBackend.mockReturnValue(true);
    const { app } = await renderWithApp(<ContributeSheet kind="price" place={makePlace()} onClose={() => {}} />, { session: { userId: 'u1' } });
    await fireEvent.changeText(screen.getByTestId('amount-input'), 'Rs 1,200');
    await fireEvent.press(screen.getByTestId('submit-price'));
    await waitFor(() => expect(screen.getByTestId('contribute-done')).toBeTruthy());
    expect(contributions.reportPrice).toHaveBeenCalledWith('osm:node/1', 1200);
    expect(app.track).toHaveBeenCalledWith('report_price', { placeId: 'osm:node/1' });
  });

  it('shows a friendly error when the server fails', async () => {
    hasBackend.mockReturnValue(true);
    contributions.reportPrice.mockRejectedValueOnce(new Error('500'));
    await renderWithApp(<ContributeSheet kind="price" place={makePlace()} onClose={() => {}} />, { session: { userId: 'u1' } });
    await fireEvent.changeText(screen.getByTestId('amount-input'), '900');
    await fireEvent.press(screen.getByTestId('submit-price'));
    await waitFor(() => expect(screen.getByTestId('form-error')).toHaveTextContent(/Something went wrong/));
  });

  it('requires a star rating before submitting', async () => {
    hasBackend.mockReturnValue(true);
    await renderWithApp(<ContributeSheet kind="rate" place={makePlace()} onClose={() => {}} />, { session: { userId: 'u1' } });
    await fireEvent.press(screen.getByTestId('submit-rating'));
    expect(screen.getByTestId('form-error')).toHaveTextContent('Choose 1 to 5 stars');
    await fireEvent.press(screen.getByTestId('star-4'));
    await fireEvent.changeText(screen.getByTestId('comment-input'), 'Great nihari');
    await fireEvent.press(screen.getByTestId('submit-rating'));
    await waitFor(() => expect(contributions.ratePlace).toHaveBeenCalledWith('osm:node/1', 4, 'Great nihari'));
  });
});

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DashboardView, type DashboardData } from '../src/pages/Dashboard';
import { EventForm } from '../src/pages/Events';

afterEach(cleanup);

const data: DashboardData = {
  places: 18234,
  confirmed_prices: 412,
  devices: 950,
  users: 120,
  searches: 4300,
  navigations: 1210,
  pending_prices: 3,
  pending_photos: 2,
  pending_places: 1,
  open_feedback: 0,
  top_searches: [{ query: 'biryani', count: 310 }, { query: 'beach', count: 120 }],
  top_places: [{ place_id: 'p1', name: 'Burns Road', count: 88 }],
  by_day: [{ day: '2026-10-26', events: 900, devices: 300 }, { day: '2026-10-27', events: 1200, devices: 410 }],
};

describe('DashboardView', () => {
  it('shows totals, pending work, top searches and the daily chart', () => {
    const onOpen = vi.fn();
    render(<DashboardView data={data} days={7} onDays={() => {}} onOpen={onOpen} />);
    expect(screen.getByText('18,234')).toBeTruthy();
    expect(screen.getByText('6 items need review')).toBeTruthy();
    expect(screen.getByText('biryani')).toBeTruthy();
    expect(screen.getByText('Burns Road')).toBeTruthy();
    expect(screen.getByRole('img', { name: /daily active devices/i }).children).toHaveLength(2);
    fireEvent.click(screen.getByText('Open review queue'));
    expect(onOpen).toHaveBeenCalledWith('review');
  });

  it('handles a brand new install with no activity', () => {
    render(<DashboardView data={{ ...data, top_searches: [], top_places: [], by_day: [], pending_prices: 0, pending_photos: 0, pending_places: 0 }} days={7} onDays={() => {}} onOpen={() => {}} />);
    expect(screen.getByText('No searches yet')).toBeTruthy();
    expect(screen.queryByText(/items need review/)).toBeNull();
  });
});

describe('EventForm', () => {
  const empty = { title: '', venue: '', starts_at: '', ends_at: '', description: '', price_text: '', lat: '', lng: '' };

  it('blocks saving and explains each problem', async () => {
    const onSave = vi.fn(async () => null);
    render(<EventForm initial={empty} onSave={onSave} onCancel={() => {}} />);
    fireEvent.click(screen.getByText('Save'));
    expect(await screen.findByText('Enter a title')).toBeTruthy();
    expect(screen.getByText('Enter a venue')).toBeTruthy();
    expect(screen.getByText('Pick a start date and time')).toBeTruthy();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves a valid event and shows server errors', async () => {
    const onSave = vi.fn(async () => 'duplicate event');
    render(<EventForm initial={{ ...empty, title: 'Food Fest', venue: 'Clifton', starts_at: '2026-11-07T18:00' }} onSave={onSave} onCancel={() => {}} />);
    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(await screen.findByText('duplicate event')).toBeTruthy();
  });
});

describe('sign-in errors say what actually went wrong', async () => {
  const { sendErrorText } = await import('../src/pages/Login');
  it.each([
    ['For security purposes, you can only request this after 42 seconds.', /Wait 42 seconds/],
    ['email rate limit exceeded', /Too many emails/],
    ['Signups not allowed for otp', /not a user yet/],
    ['Error sending magic link email', /could not send the email \(Error sending magic link email\)/],
    ['Failed to fetch', /Could not reach Supabase/],
    ['Something new', /Could not send: Something new/],
  ])('%s', (message, expected) => {
    expect(sendErrorText(message)).toMatch(expected);
  });
});

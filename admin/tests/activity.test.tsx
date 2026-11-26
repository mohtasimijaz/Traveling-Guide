import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// A stand-in for the Supabase client: activity rows, place names, and the admin-only email lookup.
const rpc = vi.fn();
const profiles = vi.fn();
const USER = '11111111-2222-3333-4444-555555555555';
const rows = [{ id: 1, type: 'search', device_id: 'dev-abc', user_id: USER, query: 'biryani', place_id: null, payload: null, lat: null, lng: null, created_at: '2026-11-26T10:00:00Z' }];

function chain(result: unknown) {
  const q: any = { select: () => q, order: () => q, range: () => q, eq: () => q, in: () => q, then: (r: (v: unknown) => unknown) => Promise.resolve(result).then(r) };
  return q;
}

vi.mock('../src/lib', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    sb: () => ({
      rpc,
      from: (table: string) => {
        if (table === 'activity_events') return chain({ data: rows, error: null });
        if (table === 'profiles') return chain(profiles());
        return chain({ data: [], error: null });
      },
    }),
  };
});

import { Activity } from '../src/pages/Activity';

afterEach(cleanup);
beforeEach(() => {
  rpc.mockReset();
  profiles.mockReset();
});

describe('User activity: who did what', () => {
  it('shows the person\'s email from the admin-only lookup', async () => {
    rpc.mockResolvedValue({ data: [{ id: USER, email: 'ali@example.com' }], error: null });
    render(<Activity />);
    expect(await screen.findByText('ali@example.com')).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith('admin_user_emails', { p_ids: [USER] });
    expect(profiles).not.toHaveBeenCalled();
  });

  it('falls back to display names while the database has not been updated', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'function admin_user_emails does not exist' } });
    profiles.mockReturnValue({ data: [{ id: USER, display_name: 'ali' }], error: null });
    render(<Activity />);
    expect(await screen.findByText('ali')).toBeTruthy();
  });
});

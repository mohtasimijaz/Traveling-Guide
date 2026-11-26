import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const updates: unknown[] = [];
const removed: string[][] = [];
const photo = { id: 7, place_id: 'p1', storage_path: 'user-1/abc.jpg', created_at: '2026-11-26T10:00:00Z', places: { name: 'Saddar Biryani' } };

function chain(table: string) {
  const result = { data: table === 'photos' ? [photo] : [], error: null };
  const q: any = {
    select: () => q, eq: () => q, order: () => q, limit: () => q, in: () => q,
    update: (v: unknown) => { updates.push({ table, v }); return q; },
    then: (r: (v: unknown) => unknown) => Promise.resolve(result).then(r),
  };
  return q;
}

vi.mock('../src/lib', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    sb: () => ({
      from: chain,
      storage: { from: () => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/place-photos/${p}` } }), remove: async (paths: string[]) => { removed.push(paths); return { data: [], error: null }; } }) },
    }),
  };
});

import { Review } from '../src/pages/Review';

afterEach(cleanup);

describe('Review queue: rejecting a photo', () => {
  it('marks it rejected and deletes the file, so its public link stops working', async () => {
    render(<Review onChange={() => {}} />);
    const reject = await screen.findAllByText('Reject');
    fireEvent.click(reject[reject.length - 1]);
    await waitFor(() => expect(removed).toEqual([['user-1/abc.jpg']]));
    expect(updates).toContainEqual({ table: 'photos', v: { status: 'rejected' } });
  });
});

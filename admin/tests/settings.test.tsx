import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib', () => ({ sb: () => { throw new Error('no network in tests'); }, formatWhen: (s: string) => `when:${s.slice(0, 10)}` }));
const { Settings } = await import('../src/pages/Settings');

afterEach(cleanup);

const store = (value: unknown = { petrol_per_litre: 280, rickshaw_base: 120 }, over = {}) => ({
  load: vi.fn(async () => ({ value, updated_at: '2026-10-28T10:00:00Z' })),
  save: vi.fn(async (_value: Record<string, number>) => {}),
  ...over,
});

describe('Planner prices page', () => {
  it('shows the saved prices, with defaults for the rest', async () => {
    render(<Settings store={store()} />);
    expect(await screen.findByDisplayValue('280')).toBeTruthy();
    expect(screen.getByLabelText(/Rickshaw: starting fare/)).toHaveProperty('value', '120');
    expect(screen.getByLabelText(/Bus \/ metro ticket/)).toHaveProperty('value', '50');
    expect(screen.getByText(/Last saved when:2026-10-28/)).toBeTruthy();
  });

  it('saves all prices in the database format', async () => {
    const s = store();
    render(<Settings store={s} />);
    fireEvent.change(await screen.findByLabelText(/Petrol/), { target: { value: '295' } });
    fireEvent.click(screen.getByText('Save prices'));
    await waitFor(() => expect(s.save).toHaveBeenCalled());
    expect(s.save.mock.calls[0][0]).toMatchObject({ petrol_per_litre: 295, rickshaw_base: 120, rickshaw_per_km: 45, ride_car_base: 150, bus_fare: 50, parking: 50 });
    expect(await screen.findByText(/Saved\. The app uses these prices/)).toBeTruthy();
  });

  it.each([['', 'empty'], ['abc', 'text'], ['10', 'too low'], ['99999', 'too high']])('rejects a petrol price that is %p (%s)', async (value) => {
    const s = store();
    render(<Settings store={s} />);
    fireEvent.change(await screen.findByLabelText(/Petrol/), { target: { value } });
    fireEvent.click(screen.getByText('Save prices'));
    expect(await screen.findByText('Enter a number from 50 to 2000')).toBeTruthy();
    expect(s.save).not.toHaveBeenCalled();
  });

  it('reports a failed save and a failed load', async () => {
    const s = store(undefined, { save: vi.fn(async () => { throw new Error('permission denied'); }) });
    render(<Settings store={s} />);
    fireEvent.click(await screen.findByText('Save prices'));
    expect(await screen.findByText('Could not save: permission denied')).toBeTruthy();
    cleanup();
    render(<Settings store={store(undefined, { load: vi.fn(async () => { throw new Error('offline'); }) })} />);
    expect(await screen.findByText(/Could not load saved settings \(offline\)\. Showing defaults\./)).toBeTruthy();
    expect(screen.getByLabelText(/Petrol/)).toHaveProperty('value', '265');
  });
});

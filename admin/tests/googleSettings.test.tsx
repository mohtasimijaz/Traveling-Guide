import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib', () => ({ sb: () => { throw new Error('no network in tests'); }, formatWhen: (s: string) => s }));
const { GoogleSettings } = await import('../src/pages/GoogleSettings');

afterEach(cleanup);

const store = (over = {}) => ({
  load: vi.fn(async () => ({ enabled: true, dailyCap: 150, usedToday: 37 })),
  save: vi.fn(async (_enabled: boolean, _cap: number) => {}),
  ...over,
});

describe('Google places settings', () => {
  it("shows today's usage against the limit", async () => {
    render(<GoogleSettings store={store()} />);
    expect((await screen.findByTestId('google-usage')).textContent).toBe('Used today: 37 of 150');
    expect(screen.getByLabelText('Use Google places')).toHaveProperty('checked', true);
  });

  it('saves a new limit and the on/off switch', async () => {
    const s = store();
    render(<GoogleSettings store={s} />);
    fireEvent.change(await screen.findByLabelText(/Daily limit/), { target: { value: '300' } });
    fireEvent.click(screen.getByLabelText('Use Google places'));
    fireEvent.click(screen.getByText('Save Google settings'));
    await waitFor(() => expect(s.save).toHaveBeenCalledWith(false, 300));
    expect(await screen.findByText(/Saved\. Phones use the new setting straight away\./)).toBeTruthy();
    expect(screen.getByTestId('google-usage').textContent).toContain('of 300');
  });

  it.each([[''], ['-5'], ['1.5'], ['abc'], ['1000000']])('rejects the limit %p', async (value) => {
    const s = store();
    render(<GoogleSettings store={s} />);
    fireEvent.change(await screen.findByLabelText(/Daily limit/), { target: { value } });
    fireEvent.click(screen.getByText('Save Google settings'));
    expect(await screen.findByText(/Enter a whole number from 0 to 100,000/)).toBeTruthy();
    expect(s.save).not.toHaveBeenCalled();
  });

  it('allows 0, which pauses Google without switching it off', async () => {
    const s = store();
    render(<GoogleSettings store={s} />);
    fireEvent.change(await screen.findByLabelText(/Daily limit/), { target: { value: '0' } });
    fireEvent.click(screen.getByText('Save Google settings'));
    await waitFor(() => expect(s.save).toHaveBeenCalledWith(true, 0));
  });

  it('explains when the settings cannot load or save', async () => {
    render(<GoogleSettings store={store({ load: vi.fn(async () => { throw new Error('relation does not exist'); }) })} />);
    expect(await screen.findByText(/Run the 20261103000000_google_places.sql migration first/)).toBeTruthy();
    cleanup();
    render(<GoogleSettings store={store({ save: vi.fn(async () => { throw new Error('permission denied'); }) })} />);
    fireEvent.click(await screen.findByText('Save Google settings'));
    expect(await screen.findByText('Could not save: permission denied')).toBeTruthy();
  });
});

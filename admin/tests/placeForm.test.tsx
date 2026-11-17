import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaceSaver } from '../src/components/PlaceForm';

// MapLibre needs WebGL, which jsdom lacks; the picker is replaced by a button that "clicks" the map.
vi.mock('../src/components/MapPicker', () => ({
  MapPicker: ({ onChange }: { onChange: (p: { lat: number; lng: number }) => void }) => (
    <button type="button" onClick={() => onChange({ lat: 24.8605, lng: 67.0265 })}>
      fake map click
    </button>
  ),
}));
vi.mock('../src/lib', () => ({ sb: () => { throw new Error('no network in tests'); } }));

const { PlaceForm } = await import('../src/components/PlaceForm');

afterEach(cleanup);

function fakeSaver(over: Partial<PlaceSaver> = {}): PlaceSaver {
  return { create: vi.fn(async () => 'admin:new-id'), update: vi.fn(async () => {}), uploadPhoto: vi.fn(async () => {}), ...over };
}

describe('PlaceForm', () => {
  it('blocks saving until name and location are set', async () => {
    const saver = fakeSaver();
    render(<PlaceForm place={null} onClose={() => {}} onSaved={() => {}} saver={saver} />);
    fireEvent.click(screen.getByText('Add place', { selector: 'button' }));
    expect(await screen.findByText('Enter a name (2–120 characters)')).toBeTruthy();
    expect(screen.getByText(/Set the location/)).toBeTruthy();
    expect(saver.create).not.toHaveBeenCalled();
  });

  it('adds a place with a map pin, weekly hours and a photo', async () => {
    const saver = fakeSaver();
    const onSaved = vi.fn();
    const onClose = vi.fn();
    render(<PlaceForm place={null} onClose={onClose} onSaved={onSaved} saver={saver} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Javed Nihari' } });
    fireEvent.click(screen.getByText('fake map click'));
    expect((screen.getByPlaceholderText('24.8607, 67.0292') as HTMLInputElement).value).toBe('24.860500, 67.026500');
    fireEvent.click(screen.getByLabelText('Weekly'));
    fireEvent.change(screen.getByLabelText('Sunday closes'), { target: { value: '00:00' } });
    const file = new File(['x'], 'nihari.jpg', { type: 'image/jpeg' });
    fireEvent.change(screen.getByLabelText('Upload a photo'), { target: { files: [file] } });
    fireEvent.click(screen.getByText('Add place', { selector: 'button' }));
    await waitFor(() => expect(saver.create).toHaveBeenCalled());
    const row = (saver.create as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(row).toMatchObject({ name: 'Javed Nihari', lat: 24.8605, lng: 67.0265, opening_hours: 'Mo-Sa 12:00-23:00; Su 12:00-24:00' });
    await waitFor(() => expect(saver.uploadPhoto).toHaveBeenCalledWith('admin:new-id', file, true));
    expect(onSaved).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('accepts a pasted Google Maps link as the location', async () => {
    const saver = fakeSaver();
    render(<PlaceForm place={null} onClose={() => {}} onSaved={() => {}} saver={saver} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Frere Hall' } });
    fireEvent.change(screen.getByPlaceholderText('24.8607, 67.0292'), { target: { value: 'https://www.google.com/maps/place/Frere+Hall/@24.8478,67.033,17z' } });
    fireEvent.click(screen.getByText('Add place', { selector: 'button' }));
    await waitFor(() => expect(saver.create).toHaveBeenCalledWith(expect.objectContaining({ lat: 24.8478, lng: 67.033 })));
  });

  it('shows server errors and stays open', async () => {
    const saver = fakeSaver({ create: vi.fn(async () => { throw new Error('duplicate key'); }) });
    const onClose = vi.fn();
    render(<PlaceForm place={null} onClose={onClose} onSaved={() => {}} saver={saver} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Test Place' } });
    fireEvent.click(screen.getByText('fake map click'));
    fireEvent.click(screen.getByText('Add place', { selector: 'button' }));
    expect(await screen.findByText('duplicate key')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('edits only the changed fields of an existing place', async () => {
    const saver = fakeSaver();
    const place = {
      id: 'osm:node/1', name: 'Kolachi', category: 'eat' as const, kind: 'restaurant', lat: 24.8, lng: 67.06, address: null, area: 'Do Darya', city: 'karachi' as const, city_locked: false, city_review: false, phone: null, website: null,
      opening_hours: null, price_min: null, price_max: null, price_band: 4, price_status: 'estimated', price_locked: false, free: false, tips: null,
      is_hidden: false, photo_url: null, rating_avg: null, rating_count: 0, source: 'osm',
    };
    render(<PlaceForm place={place} onClose={() => {}} onSaved={() => {}} saver={saver} />);
    fireEvent.change(screen.getByLabelText('Phone (optional)'), { target: { value: '021 111 222 333' } });
    fireEvent.click(screen.getByText('Save changes'));
    await waitFor(() => expect(saver.update).toHaveBeenCalledWith('osm:node/1', { phone: '021111222333' }));
    expect(saver.create).not.toHaveBeenCalled();
  });
});

describe('PlaceForm city', () => {
  it('saves the city automatically, or locked when the admin picks one', async () => {
    const saver = fakeSaver();
    render(<PlaceForm place={null} onClose={() => {}} onSaved={() => {}} saver={saver} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Pindi Tikka' } });
    fireEvent.click(screen.getByText('fake map click'));
    fireEvent.change(screen.getByLabelText('City'), { target: { value: 'karachi' } });
    fireEvent.click(screen.getByText('Add place', { selector: 'button' }));
    await waitFor(() => expect(saver.create).toHaveBeenCalledWith(expect.objectContaining({ city: 'karachi', city_locked: true, city_review: false })));
  });

  it('offers every listed region for the map before a pin is set', () => {
    render(<PlaceForm place={null} onClose={() => {}} onSaved={() => {}} saver={fakeSaver()} />);
    expect(screen.getByLabelText('Open the map on')).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Islamabad & Rawalpindi' })).toBeTruthy();
    fireEvent.click(screen.getByText('fake map click'));
    expect(screen.queryByLabelText('Open the map on')).toBeNull();
  });

  it('asks the admin to confirm a border place', () => {
    const place = {
      id: 'osm:node/2', name: 'Border Cafe', category: 'eat' as const, kind: 'cafe', lat: 33.6625, lng: 73.0846, address: null, area: 'Faizabad', city: 'rawalpindi' as const,
      city_locked: false, city_review: true, phone: null, website: null, opening_hours: null, price_min: null, price_max: null, price_band: 1, price_status: 'estimated',
      price_locked: false, free: false, tips: null, is_hidden: false, photo_url: null, rating_avg: null, rating_count: 0, source: 'osm',
    };
    render(<PlaceForm place={place} onClose={() => {}} onSaved={() => {}} saver={fakeSaver()} />);
    expect(screen.getByText(/near a city border/)).toBeTruthy();
  });
});

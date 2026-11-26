import { describe, expect, it, vi } from 'vitest';

// MapLibre 6 cannot find its worker file inside a bundled site by itself; without setWorkerUrl the
// admin map shows no streets (this happened when upgrading for the security fix).
const setWorkerUrl = vi.fn();
vi.mock('maplibre-gl', () => ({ setWorkerUrl, Map: vi.fn(), Marker: vi.fn(), NavigationControl: vi.fn() }));
vi.mock('maplibre-gl/dist/maplibre-gl.css', () => ({}));

describe('admin map picker', () => {
  it('tells MapLibre where its bundled worker file is', async () => {
    await import('../src/components/MapPicker');
    expect(setWorkerUrl).toHaveBeenCalledTimes(1);
    expect(String(setWorkerUrl.mock.calls[0][0])).toMatch(/maplibre-gl-worker.*\.mjs/);
  });
});

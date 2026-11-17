import { appVersionLabel } from '@/lib/appVersion';

const mockUpdates: { isEmbeddedLaunch: boolean; createdAt: Date | null } = { isEmbeddedLaunch: true, createdAt: null };
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: require('../app.json').expo.version } } }));
jest.mock('expo-updates', () => ({
  __esModule: true,
  get isEmbeddedLaunch() {
    return mockUpdates.isEmbeddedLaunch;
  },
  get createdAt() {
    return mockUpdates.createdAt;
  },
}));

describe('version shown in Profile', () => {
  it('is the real app version, never a hand-typed one', () => {
    expect(appVersionLabel()).toBe(`v${require('../app.json').expo.version}`);
    expect(appVersionLabel()).toBe('v1.2.0');
  });

  it('adds the date of an over-the-air update when one is running', () => {
    mockUpdates.isEmbeddedLaunch = false;
    mockUpdates.createdAt = new Date('2026-11-03T10:00:00Z');
    expect(appVersionLabel()).toBe('v1.2.0 · update 3 Nov');
    mockUpdates.isEmbeddedLaunch = true;
    mockUpdates.createdAt = null;
  });
});

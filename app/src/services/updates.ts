import * as Updates from 'expo-updates';

let pending = false;

/**
 * Fixes published over the air reach the phone on the next open instead of the one after: a new
 * update found within the first seconds of opening the app is applied at once (a quick restart);
 * one found later is applied the next time the app comes back to the screen.
 */
export async function checkForUpdate(openedAt: number): Promise<void> {
  try {
    if (__DEV__ || !Updates.isEnabled) return;
    if (pending) {
      await Updates.reloadAsync();
      return;
    }
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) return;
    const fetched = await Updates.fetchUpdateAsync();
    if (!fetched.isNew) return;
    if (Date.now() - openedAt < 15000) await Updates.reloadAsync();
    else pending = true;
  } catch {
    // Offline or updates unavailable (web, tests): the phone keeps the code it has.
  }
}

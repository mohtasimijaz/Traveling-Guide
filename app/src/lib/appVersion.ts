import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

/**
 * "v1.2.0", plus the date of the over-the-air update when one is running ("v1.2.0 · update 3 Nov"),
 * so it's easy to check which code a phone has.
 */
export function appVersionLabel(): string {
  const version = Constants.expoConfig?.version;
  if (!version) return '';
  let update = '';
  try {
    if (!Updates.isEmbeddedLaunch && Updates.createdAt) {
      update = ` · update ${Updates.createdAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
    }
  } catch {
    // Updates aren't available (web, tests): the version alone.
  }
  return `v${version}${update}`;
}

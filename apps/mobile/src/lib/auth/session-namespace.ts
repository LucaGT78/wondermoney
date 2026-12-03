import * as SecureStore from 'expo-secure-store'

import { getApiOrigin, getBetterAuthStoragePrefix } from './cookie-prefix'

/**
 * The two SecureStore entries `@better-auth/expo` keeps for one API origin: its
 * cookie jar and the cached session payload beside it.
 */
export const betterAuthSessionKeys = (apiBaseUrl: string): readonly [string, string] => {
  const prefix = getBetterAuthStoragePrefix(apiBaseUrl)
  return [`${prefix}_cookie`, `${prefix}_session_data`]
}

/**
 * Drops everything this device stored for that origin's session. Called when the app
 * stops talking to it, so its token is never offered to the next origin as a bearer
 * credential. A failure propagates: the caller must not treat a still-readable
 * session as cleared.
 */
export async function clearBetterAuthSession(
  apiBaseUrl: string,
  deleteItem: (key: string) => Promise<void> = SecureStore.deleteItemAsync,
): Promise<void> {
  for (const key of betterAuthSessionKeys(apiBaseUrl)) await deleteItem(key)
}

/**
 * The address whose stored session a switch has to clear before the new runtime reads
 * its own jar: the previous one, whenever the app is leaving that origin. Pairing on the
 * current server keeps the same origin — it writes a fresh cookie there — so nothing is
 * cleared.
 */
export function sessionOriginToClear(previous: string | null, next: string | null): string | null {
  if (previous === null) return null
  if (next === null) return previous
  return getApiOrigin(previous) === getApiOrigin(next) ? null : previous
}

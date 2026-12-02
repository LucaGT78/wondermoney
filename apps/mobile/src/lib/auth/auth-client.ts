import { expoClient } from '@better-auth/expo/client'
import { createAuthClient } from 'better-auth/client'
import { twoFactorClient } from 'better-auth/client/plugins'
import * as SecureStore from 'expo-secure-store'

import {
  getApiOrigin,
  getBetterAuthCookiePrefix,
  getBetterAuthStoragePrefix,
  LEGACY_PRODUCTION_STORAGE_PREFIX,
  PRODUCTION_API_ORIGIN,
} from './cookie-prefix'
import {
  createBetterAuthExpoStorage,
  type BetterAuthExpoStorage,
  withLegacySessionAlias,
} from './secure-session-storage'

export type ApiAuthClientConfig = Readonly<{
  /**
   * The WonderMoney API origin (e.g. `https://api.wonder.money`). better-auth
   * appends its default `/api/auth` base path, so the existing server surface is
   * reused unchanged; `/v1/*` calls reuse the opaque session token this client
   * holds (see `app-auth-adapter.ts`).
   */
  baseUrl: string
  /** The Expo URL scheme better-auth uses for OAuth/recovery deep links (`wondermoney`). */
  scheme: string
  /**
   * Override for tests. Production always uses the hardened SecureStore adapter
   * below — there is no plaintext fallback.
   */
  storage?: BetterAuthExpoStorage
}>

/**
 * Constructs the better-auth Expo client. This is side-effect free apart from
 * reading persisted cookies from SecureStore, and issues no network request.
 *
 * `expoClient` persists the session cookie (and its cached session payload) in
 * the platform keychain through the hardened secure-session-storage adapter;
 * `twoFactorClient` adds the `twoFactor.enable/disable/verifyTotp/verifyBackupCode`
 * surface.
 *
 * Two prefixes, and they are not the same value: `cookiePrefix` has to match the
 * cookie names the server issues, so it is the server's decision; `storagePrefix`
 * is this device's namespace for one origin (see `getBetterAuthStoragePrefix`).
 */
export function createExpoAuthPlugin({ baseUrl, scheme, storage }: ApiAuthClientConfig) {
  const storagePrefix = getBetterAuthStoragePrefix(baseUrl)
  const base = storage ?? createBetterAuthExpoStorage(SecureStore)

  return expoClient({
    scheme,
    cookiePrefix: getBetterAuthCookiePrefix(baseUrl),
    storagePrefix,
    // Production is the one origin whose namespace is new to installed apps, so it is
    // the one that has to read the jar `prod.better-auth` left behind. A self-hosted
    // install has no such bridge on purpose: `better-auth_cookie` was shared by every
    // self-hosted server, so the entry cannot be attributed to the origin reading it,
    // and adopting it would carry the very token this namespace exists to contain.
    // Those installs sign in once more (see `switchServer` in `app/_layout.tsx`).
    storage: getApiOrigin(baseUrl) === PRODUCTION_API_ORIGIN
      ? withLegacySessionAlias(base, storagePrefix, LEGACY_PRODUCTION_STORAGE_PREFIX)
      : base,
  })
}

export function createApiAuthClient({ baseUrl, scheme, storage }: ApiAuthClientConfig) {
  return createAuthClient({
    baseURL: baseUrl,
    plugins: [
      createExpoAuthPlugin({ baseUrl, scheme, storage }),
      twoFactorClient(),
    ],
    // The session lifecycle owns foreground/background refresh explicitly (see
    // session-lifecycle.ts), so the client itself does not poll or refetch on
    // focus — that would race the operation-scope/epoch machinery.
    sessionOptions: { refetchInterval: 0, refetchOnWindowFocus: false },
  })
}

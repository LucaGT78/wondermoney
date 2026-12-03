/** The hosted API, the only origin the server issues prefixed cookie names for. */
export const PRODUCTION_API_ORIGIN = 'https://api.wonder.money'

/**
 * The storage namespace every build before per-origin namespaces wrote production
 * sessions under, so an existing production install can still be read once.
 */
export const LEGACY_PRODUCTION_STORAGE_PREFIX = 'prod.better-auth'

/**
 * Keep production mobile auth cookies isolated from the default namespace used
 * by local and staging API deployments. This is the server's cookie-name prefix
 * (it names the `set-cookie` better-auth sends), never a storage namespace: the
 * server has no way to name a namespace per self-hosted address.
 */
export const getBetterAuthCookiePrefix = (apiBaseUrl: string): string | undefined =>
  apiBaseUrl === PRODUCTION_API_ORIGIN ? 'prod.better-auth' : undefined

/** The origin of a base URL, or its trimmed text when it is not a URL yet. */
export const getApiOrigin = (apiBaseUrl: string): string => {
  try {
    return new URL(apiBaseUrl).origin
  } catch {
    return apiBaseUrl.trim()
  }
}

/** FNV-1a, 32 bits, as eight lowercase hex digits: short and stable across builds. */
const fnv1aHash = (value: string): string => {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * The SecureStore namespace one server's better-auth jar lives in. Every origin
 * gets its own — production included — so no server can be handed another one's
 * session token. A namespace, not a secret: the hash only has to tell the
 * addresses a person may point the app at apart.
 */
export const getBetterAuthStoragePrefix = (apiBaseUrl: string): string =>
  `srv.${fnv1aHash(getApiOrigin(apiBaseUrl))}.better-auth`

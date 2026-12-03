import type { BetterAuthClientPort, BetterAuthSessionData } from './app-auth-adapter'
import { createAppAuthAdapter } from './app-auth-adapter'
import { createExpoAuthPlugin } from './auth-client'
import { getBetterAuthStoragePrefix, LEGACY_PRODUCTION_STORAGE_PREFIX } from './cookie-prefix'
import type { BetterAuthExpoStorage } from './secure-session-storage'

const PRODUCTION_API = 'https://api.wonder.money'
const PRODUCTION_STORAGE_PREFIX = getBetterAuthStoragePrefix(PRODUCTION_API)

const createKeychain = (seed: Map<string, string> = new Map()) => {
  const values = seed
  const storage: BetterAuthExpoStorage = {
    getItem: (key) => values.get(key) ?? null,
    getItemAsync: async (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    setItemAsync: async (key, value) => { values.set(key, value) },
    removeItemAsync: async (key) => { values.delete(key) },
  }
  return { storage, values }
}

const productionPlugin = (storage: BetterAuthExpoStorage) =>
  createExpoAuthPlugin({ baseUrl: PRODUCTION_API, scheme: 'wondermoney', storage })

const signInResponse = () => ({
  request: { url: `${PRODUCTION_API}/api/auth/sign-in/email` },
  response: new Response(null, {
    headers: {
      'set-cookie': 'prod.better-auth.session_token=production-session-token; Path=/; HttpOnly',
    },
  }),
  data: { user: { id: 'user-1' } },
})

const sessionData: BetterAuthSessionData = {
  session: { token: 'raw-session-token' },
  user: { id: 'user-1' },
}

const readSession = async (actions: { getCookie: () => Promise<string> }) => {
  const adapter = createAppAuthAdapter({
    getCookie: actions.getCookie,
    getSession: async () => ({ data: sessionData, error: null }),
  } as BetterAuthClientPort)
  return adapter.getSession()
}

describe('production Expo cookie storage namespace', () => {
  it('reads the jar the previous production namespace left behind', async () => {
    const legacyCookie = JSON.stringify({
      'prod.better-auth.session_token': { value: 'legacy-production-token', expires: null },
    })
    const { storage, values } = createKeychain(
      new Map([[`${LEGACY_PRODUCTION_STORAGE_PREFIX}_cookie`, legacyCookie]]),
    )

    const plugin = productionPlugin(storage)
    const actions = plugin.getActions(undefined, { notify: jest.fn() } as never)

    await expect(readSession(actions)).resolves.toEqual({
      data: { session: { user: { id: 'user-1' }, accessToken: 'legacy-production-token' } },
      error: null,
    })
    // Reading does not move it: only a write may retire the old entry.
    expect(values.get(`${LEGACY_PRODUCTION_STORAGE_PREFIX}_cookie`)).toBe(legacyCookie)
  })

  it('writes under the namespaced key, retires the alias, and leaves the default jar alone', async () => {
    const otherServerCookie = JSON.stringify({
      'better-auth.session_token': { value: 'legacy-staging-token', expires: null },
    })
    const legacyCookie = JSON.stringify({
      'prod.better-auth.session_token': { value: 'legacy-production-token', expires: null },
    })
    const { storage, values } = createKeychain(new Map([
      ['better-auth_cookie', otherServerCookie],
      [`${LEGACY_PRODUCTION_STORAGE_PREFIX}_cookie`, legacyCookie],
    ]))

    const plugin = productionPlugin(storage)
    const actions = plugin.getActions(undefined, { notify: jest.fn() } as never)
    await plugin.fetchPlugins[0].hooks.onSuccess(signInResponse() as never)

    await expect(readSession(actions)).resolves.toEqual({
      data: { session: { user: { id: 'user-1' }, accessToken: 'production-session-token' } },
      error: null,
    })
    expect(values.get(`${PRODUCTION_STORAGE_PREFIX}_cookie`)).toContain('production-session-token')
    expect(values.has(`${LEGACY_PRODUCTION_STORAGE_PREFIX}_cookie`)).toBe(false)
    expect(values.get('better-auth_cookie')).toBe(otherServerCookie)
  })
})

import { getBetterAuthStoragePrefix } from './cookie-prefix'
import { betterAuthSessionKeys, clearBetterAuthSession, sessionOriginToClear } from './session-namespace'

describe('betterAuthSessionKeys', () => {
  it('names the cookie jar and the cached session under the origin namespace', () => {
    const prefix = getBetterAuthStoragePrefix('https://api.example.test')

    expect(betterAuthSessionKeys('https://api.example.test')).toEqual([
      `${prefix}_cookie`,
      `${prefix}_session_data`,
    ])
    expect(betterAuthSessionKeys('https://api.example.test')).toEqual([
      'srv.f1728960.better-auth_cookie',
      'srv.f1728960.better-auth_session_data',
    ])
  })

  it('never returns another origin, or the legacy default, for a server', () => {
    expect(betterAuthSessionKeys('https://api.example.test')).not.toEqual(
      betterAuthSessionKeys('https://money.example.test'),
    )
    expect(betterAuthSessionKeys('https://api.wonder.money')).not.toContain('better-auth_cookie')
    expect(betterAuthSessionKeys('https://api.wonder.money')).not.toContain('prod.better-auth_cookie')
  })
})

describe('clearBetterAuthSession', () => {
  it('deletes both entries of that origin and nothing else', async () => {
    const deleteItem = jest.fn(() => Promise.resolve())

    await clearBetterAuthSession('https://api.example.test', deleteItem)

    expect(deleteItem.mock.calls).toEqual([
      ['srv.f1728960.better-auth_cookie'],
      ['srv.f1728960.better-auth_session_data'],
    ])
  })

  it('reports a failed delete instead of treating the session as cleared', async () => {
    const deleteItem = jest.fn(() => Promise.reject(new Error('keychain locked')))

    await expect(clearBetterAuthSession('https://api.example.test', deleteItem)).rejects.toThrow('keychain locked')
  })
})

describe('sessionOriginToClear', () => {
  it('clears nothing when the address did not change', () => {
    expect(sessionOriginToClear('https://api.example.test', 'https://api.example.test')).toBeNull()
    expect(sessionOriginToClear('https://api.example.test/', 'https://api.example.test')).toBeNull()
  })

  it('clears the previous address when the app moves to another origin', () => {
    expect(sessionOriginToClear('https://api.example.test', 'https://money.example.test'))
      .toBe('https://api.example.test')
    expect(sessionOriginToClear('https://api.example.test', 'http://localhost:3001'))
      .toBe('https://api.example.test')
    expect(sessionOriginToClear('http://localhost:3011', 'https://api.wonder.money'))
      .toBe('http://localhost:3011')
  })

  it('clears the previous address when the switch has no next one', () => {
    expect(sessionOriginToClear('https://api.example.test', null)).toBe('https://api.example.test')
  })

  it('clears nothing when there was no previous address', () => {
    expect(sessionOriginToClear(null, 'https://api.example.test')).toBeNull()
    expect(sessionOriginToClear(null, null)).toBeNull()
  })
})

import {
  getApiOrigin,
  getBetterAuthCookiePrefix,
  getBetterAuthStoragePrefix,
} from './cookie-prefix'

describe('getBetterAuthCookiePrefix', () => {
  it('uses the production cookie prefix only for the production API', () => {
    expect(getBetterAuthCookiePrefix('https://api.wonder.money')).toBe('prod.better-auth')
    expect(getBetterAuthCookiePrefix('https://staging.api.wonder.money')).toBeUndefined()
    expect(getBetterAuthCookiePrefix('http://localhost:3001')).toBeUndefined()
  })
})

describe('getApiOrigin', () => {
  it('keeps the origin and drops any path', () => {
    expect(getApiOrigin('https://api.wonder.money')).toBe('https://api.wonder.money')
    expect(getApiOrigin('https://api.example.test/')).toBe('https://api.example.test')
    expect(getApiOrigin('http://localhost:3001/api')).toBe('http://localhost:3001')
  })

  it('falls back to the trimmed text of something that is not a URL', () => {
    expect(getApiOrigin(' money.example.com ')).toBe('money.example.com')
    expect(getApiOrigin('')).toBe('')
  })

  it('treats one origin as one origin whatever its base path', () => {
    expect(getApiOrigin('https://api.example.test')).toBe(getApiOrigin('https://api.example.test/api/auth'))
  })
})

describe('getBetterAuthStoragePrefix', () => {
  it('gives every origin its own namespace', () => {
    const prefixes = [
      'https://api.wonder.money',
      'https://api.example.test',
      'http://localhost:3001',
      'http://localhost:3011',
    ].map(getBetterAuthStoragePrefix)

    expect(new Set(prefixes).size).toBe(prefixes.length)
    expect(getBetterAuthStoragePrefix('https://api.example.test')).not.toBe(
      getBetterAuthStoragePrefix('https://money.example.test'),
    )
  })

  it('keeps a server on its namespace across calls and across base paths of one origin', () => {
    expect(getBetterAuthStoragePrefix('https://api.example.test')).toBe('srv.f1728960.better-auth')
    expect(getBetterAuthStoragePrefix('https://api.example.test')).toBe('srv.f1728960.better-auth')
    expect(getBetterAuthStoragePrefix('https://api.example.test/api/auth')).toBe('srv.f1728960.better-auth')
  })

  it('namespaces production too, in the same shape as every other origin', () => {
    expect(getBetterAuthStoragePrefix('https://api.wonder.money')).toBe('srv.a0636321.better-auth')
    expect(getBetterAuthStoragePrefix('https://api.wonder.money')).toMatch(/^srv\.[0-9a-f]{8}\.better-auth$/)
    expect(getBetterAuthStoragePrefix('https://api.wonder.money')).not.toBe('prod.better-auth')
  })

  it('produces a SecureStore-safe key suffix for every origin', () => {
    for (const origin of ['https://api.wonder.money', 'http://localhost:3001', 'money.example.com']) {
      expect(`${getBetterAuthStoragePrefix(origin)}_cookie`).toMatch(/^[A-Za-z0-9._-]+$/)
    }
  })
})

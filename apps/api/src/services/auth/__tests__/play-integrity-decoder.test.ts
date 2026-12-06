import { generateKeyPairSync } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { googleIntegrityTokenDecoder } from '@service/auth/play-integrity';

/*
 * `decodeIntegrityToken` as Google's REST API answers it, behind the service account's OAuth
 * token (google-auth-library signs the assertion; Google's token endpoint is stubbed here).
 */

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const serviceAccount = {
  clientEmail: 'signup@example.iam.gserviceaccount.test',
  privateKey: privateKey.export({ format: 'pem', type: 'pkcs8' }),
};

function googleAnswering(decode: () => Promise<Response> | Response) {
  const calls: { body: string; headers: Headers; url: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: Request | string | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
    const body = input instanceof Request ? await input.text() : String(init?.body ?? '');
    calls.push({ body, headers, url });
    if (url.startsWith('https://oauth2.googleapis.com/token') || url.startsWith('https://www.googleapis.com/oauth2/')) {
      return new Response(JSON.stringify({ access_token: 'access-token', expires_in: 3600, token_type: 'Bearer' }), { headers: { 'content-type': 'application/json' } });
    }
    return decode();
  }));
  return calls;
}

describe('decoding an integrity token with Google', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks decodeIntegrityToken for this package, as the service account, and answers the verdict', async () => {
    const verdict = { requestDetails: { requestPackageName: 'org.example.money' } };
    const calls = googleAnswering(() => new Response(JSON.stringify({ tokenPayloadExternal: verdict }), { headers: { 'content-type': 'application/json' } }));

    const decoded = await googleIntegrityTokenDecoder(serviceAccount)('org.example.money', 'integrity-token');

    expect(decoded).toEqual({ status: 'decoded', verdict });
    const decodeCall = calls.find((call) => call.url.startsWith('https://playintegrity.googleapis.com/'));
    expect(decodeCall?.url).toBe('https://playintegrity.googleapis.com/v1/org.example.money:decodeIntegrityToken');
    expect(decodeCall?.headers.get('authorization')).toBe('Bearer access-token');
    expect(JSON.parse(decodeCall?.body ?? '{}')).toEqual({ integrity_token: 'integrity-token' });
  });

  it('answers invalid for a token Google refuses (400)', async () => {
    googleAnswering(() => new Response('{"error":{"code":400}}', { status: 400 }));

    await expect(googleIntegrityTokenDecoder(serviceAccount)('org.example.money', 'junk')).resolves.toEqual({ status: 'invalid' });
  });

  it.each([
    ['refuses the service account (403)', () => new Response('{}', { status: 403 })],
    ['fails (503)', () => new Response('{}', { status: 503 })],
    ['cannot be reached', () => Promise.reject(new TypeError('fetch failed'))],
  ])('answers unavailable when Google %s', async (_case, answer) => {
    googleAnswering(answer);

    await expect(googleIntegrityTokenDecoder(serviceAccount)('org.example.money', 'integrity-token')).resolves.toEqual({ status: 'unavailable' });
  });
});

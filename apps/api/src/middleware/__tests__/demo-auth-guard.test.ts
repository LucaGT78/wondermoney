import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { rawClient } from '@app/__tests__/__helpers__/raw-http';
import { blockDemoAuthAccountChanges } from '@middleware/demo-auth-guard';
import { getAuthSession } from '@service/auth/better-auth';
import { DEMO_ACCOUNT_EMAIL } from '@service/auth/demo-session';

/*
 * The demo guard on its own, without the path check the app mounts ahead of it: it still never
 * lets through a path that better-auth would run as a different route than the one it classified.
 */

const demoSession = {
  session: { createdAt: new Date(), id: 'session-id' },
  user: { email: DEMO_ACCOUNT_EMAIL, emailVerified: true, id: 'user-id', twoFactorEnabled: false },
};

function guardedApp() {
  const handled = vi.fn();
  const app = express();
  app.use('/api/auth', blockDemoAuthAccountChanges);
  app.all('/api/auth/*splat', (req, res) => {
    handled(req.originalUrl);
    res.status(200).json({ ok: true });
  });
  return { app, handled };
}

describe('blockDemoAuthAccountChanges mounted alone', () => {
  afterEach(() => {
    vi.mocked(getAuthSession).mockReset();
  });

  it.each([
    '/api/auth/sign-in/%2e%2e/update-user',
    '/api/auth/sign-in/../update-user',
    '/api/auth/sign-in/..\\update-user',
    '/api/auth/callback/%2E%2E/revoke-other-sessions',
  ])('refuses %s for the demo session', async (path) => {
    vi.mocked(getAuthSession).mockResolvedValue(demoSession);
    const { app, handled } = guardedApp();
    const client = await rawClient(app);
    try {
      const res = await client.send('POST', path, { body: { name: 'Changed' } });

      expect(res.status).toBe(400);
      expect(handled).not.toHaveBeenCalled();
    } finally {
      await client.close();
    }
  });

  it('still lets the demo session sign in, with a query string', async () => {
    vi.mocked(getAuthSession).mockResolvedValue(demoSession);
    const { app, handled } = guardedApp();
    const client = await rawClient(app);
    try {
      const res = await client.send('POST', '/api/auth/sign-in/email?callbackURL=%2Fdashboard', { body: {} });

      expect(res.status).toBe(200);
      expect(handled).toHaveBeenCalledWith('/api/auth/sign-in/email?callbackURL=%2Fdashboard');
    } finally {
      await client.close();
    }
  });
});

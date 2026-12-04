import { generateKeyPairSync } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env['CREDENTIAL_ENCRYPTION_KEY_V1'] = Buffer.alloc(32, 5).toString('base64');
});
vi.mock('@app/app', async () => ({ DI: (await import('@app/database/di')).DI }));
vi.mock('@service/auth/better-auth', async () => (await import('@app/__tests__/__helpers__/auth-session-double')).mockAuthSession());

/** Enable Banking's API: which calls were made, and one EUR account in every consented session. */
const provider = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('@service/enable-banking/enable-banking-client.service', () => ({
  createEnableBankingClient: () => {
    const record = <T>(method: string, value: T) => { provider.calls.push(method); return Promise.resolve(value); };
    return {
      exchangeSession: () => record('exchangeSession', {
        access: { validUntil: '2027-06-01T00:00:00.000Z' },
        accounts: [{ account_id: { iban: 'PT50000000000000000000001' }, currency: 'EUR', name: 'Linked current account', uid: 'eb-account-1' }],
        sessionId: 'session-1',
      }),
      listInstitutions: () => record('listInstitutions', [{ country: 'PT', logo: '', maximum_consent_validity: 7_776_000, name: 'Banco Exemplo' }]),
      startAuthorization: () => record('startAuthorization', { authorizationId: 'auth-1', psuIdHash: 'hash', url: 'https://bank.example/consent' }),
    };
  },
}));

/** The operator's key file, read through the seam instead of the disk. */
const keyFiles = vi.hoisted(() => {
  const files: Record<string, string> = {};
  return { files };
});
vi.mock('@utils/read-secret-file', () => ({
  readSecretFile: (path: string) => {
    const content = keyFiles.files[path];
    if (content === undefined) throw Object.assign(new Error(`ENOENT: no such file or directory, open '${path}'`), { code: 'ENOENT' });
    return content;
  },
}));

import { RequestContext } from '@mikro-orm/postgresql';
import express from 'express';
import request from 'supertest';

import { addPartner, type Household, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { tenantHttp, useRequestContextEm } from '@app/__tests__/__helpers__/tenant-http';
import { DI } from '@app/database/di';
import { enableBankingCallback } from '@controller/enable-banking-callback';
import { Account } from '@entity/Account';
import type { Appuser } from '@entity/Appuser';
import { AppuserTenant, HouseholdRole } from '@entity/AppuserTenant';
import { BankConnection } from '@entity/BankConnection';
import { EnableBankingConnection, EnableBankingConnectionStatus } from '@entity/EnableBankingConnection';
import { errorHandler } from '@middleware/error-handler';
import bankingRoutes from '@route/banking';
import { encodeEnableBankingInstitutionId } from '@utils/enable-banking-institution-id';
import { ERROR_CODE } from '@utils/errors';

/*
 * Linking a bank adds accounts to the household that every member sees, so it is a write on
 * shared data: only a role that may change the household (owner, admin, member) starts one, and
 * the consent callback, which carries no session, creates accounts only while the person who
 * started the link still holds such a role there.
 */

const KEY_FILE = '/run/secrets/enable_banking_private_key';
const INSTANCE_PEM = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'pem', type: 'pkcs8' });
const BANK_ID = encodeEnableBankingInstitutionId({ country: 'PT', name: 'Banco Exemplo' });

describe('who may link a bank to the household', () => {
  const db = useTestDatabase();
  useRequestContextEm(db);
  const banking = tenantHttp('/v1/banking', bankingRoutes);

  /** The public consent callback, mounted as the app mounts it: no session, no tenant. */
  const callbackApp = express();
  callbackApp.use((_req, _res, next) => {
    if (!DI.orm) throw new Error('Test database is not started');
    RequestContext.create(DI.orm.em, next);
  });
  callbackApp.get('/v1/banking/enable-banking/callback', enableBankingCallback);
  callbackApp.use(errorHandler);
  const callback = (state: string) => request(callbackApp).get('/v1/banking/enable-banking/callback').query({ code: 'consent-code', state });

  const startLink = (who: Appuser) => banking.as(who).post(`/v1/banking/bank/${BANK_ID}/start`);
  const connectionsIn = (household: Household) => db.em().fork().find(EnableBankingConnection, { tenantKey: household.tenant }, { filters: false });
  const bankConnectionsIn = (household: Household) => db.em().fork().find(BankConnection, { tenantKey: household.tenant }, { filters: false });
  const linkedAccountsIn = (household: Household) => db.em().fork().find(Account, { accountId: 'eb-account-1', tenantKey: household.tenant }, { filters: false });
  const setRole = (household: Household, who: Appuser, change: Partial<Pick<AppuserTenant, 'recordActive' | 'role'>>) =>
    db.em().fork().nativeUpdate(AppuserTenant, { appuserKey: who, tenantKey: household.tenant }, change);
  /** A started link's state, as the bank hands it back to the callback. */
  const startedState = async (household: Household, who: Appuser) =>
    (await db.em().fork().findOneOrFail(EnableBankingConnection, { appuserKey: who, tenantKey: household.tenant }, { filters: false })).state;

  beforeEach(() => {
    provider.calls = [];
    // The instance credential under a production contract: every household may link with it,
    // so the household role is the only thing that decides.
    keyFiles.files = { [KEY_FILE]: INSTANCE_PEM };
    vi.stubEnv('ENABLE_BANKING_APP_ID', 'instance-app');
    vi.stubEnv('ENABLE_BANKING_PRIVATE_KEY_FILE', KEY_FILE);
    vi.stubEnv('ENABLE_BANKING_PRODUCTION_CONTRACT', 'true');
    vi.stubEnv('BANK_PROVIDERS', 'enable_banking');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('starting a link', () => {
    it('refuses a viewer with 403 household_read_only and creates no connection', async () => {
      const household = await seedHousehold(db.em());
      const viewer = await addPartner(db.em(), household, { role: HouseholdRole.VIEWER });

      const response = await startLink(viewer);

      expect(response.status).toBe(403);
      expect(response.body).toMatchObject({ code: ERROR_CODE.HOUSEHOLD_READ_ONLY });
      expect(response.body).not.toHaveProperty('redirectUrl');
      expect(await connectionsIn(household)).toEqual([]);
      expect(await bankConnectionsIn(household)).toEqual([]);
      expect(provider.calls).toEqual([]);
    });

    it.each([HouseholdRole.OWNER, HouseholdRole.ADMIN, HouseholdRole.MEMBER])('lets the %s start one', async (role) => {
      const household = await seedHousehold(db.em());
      const person = role === HouseholdRole.OWNER ? household.appuser : await addPartner(db.em(), household, { role });

      const response = await startLink(person);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ redirectUrl: 'https://bank.example/consent' });
      const connections = await connectionsIn(household);
      expect(connections).toHaveLength(1);
      expect(connections[0]?.status).toBe(EnableBankingConnectionStatus.CREATED);
    });

    // Mobile builds already in the stores still start a link with a GET; the deprecated alias runs
    // the same controller, so its role check answers a viewer whatever the method.
    describe('through the deprecated GET alias', () => {
      const startLinkWithGet = (who: Appuser) => banking.as(who).get(`/v1/banking/bank/${BANK_ID}/start`);

      it('refuses a viewer with 403 household_read_only and creates no connection', async () => {
        const household = await seedHousehold(db.em());
        const viewer = await addPartner(db.em(), household, { role: HouseholdRole.VIEWER });

        const response = await startLinkWithGet(viewer);

        expect(response.status).toBe(403);
        expect(response.body).toMatchObject({ code: ERROR_CODE.HOUSEHOLD_READ_ONLY });
        expect(response.body).not.toHaveProperty('redirectUrl');
        expect(await connectionsIn(household)).toEqual([]);
        expect(await bankConnectionsIn(household)).toEqual([]);
        expect(provider.calls).toEqual([]);
      });

      it('lets a member start one, with the same answer as the POST', async () => {
        const household = await seedHousehold(db.em());
        const member = await addPartner(db.em(), household);

        const response = await startLinkWithGet(member);

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ redirectUrl: 'https://bank.example/consent' });
        expect(await connectionsIn(household)).toHaveLength(1);
      });
    });
  });

  describe('completing a link at the consent callback', () => {
    it('creates the bank’s accounts in the household for a member who still may write', async () => {
      const household = await seedHousehold(db.em());
      const member = await addPartner(db.em(), household);
      expect((await startLink(member)).status).toBe(200);

      const response = await callback(await startedState(household, member));

      expect(response.status).toBe(302);
      expect(response.headers['location']).toContain('enableBankingConnection=success');
      expect(await linkedAccountsIn(household)).toHaveLength(1);
      expect((await connectionsIn(household))[0]?.status).toBe(EnableBankingConnectionStatus.LINKED);
    });

    it('creates no account when the person who started it has become a viewer, and fails the connection', async () => {
      const household = await seedHousehold(db.em());
      const member = await addPartner(db.em(), household);
      expect((await startLink(member)).status).toBe(200);
      const state = await startedState(household, member);
      await setRole(household, member, { role: HouseholdRole.VIEWER });
      provider.calls = [];

      const response = await callback(state);

      expect(response.status).toBe(302);
      expect(response.headers['location']).toContain('enableBankingConnection=error');
      expect(await linkedAccountsIn(household)).toEqual([]);
      expect((await connectionsIn(household))[0]?.status).toBe(EnableBankingConnectionStatus.ERROR);
      expect((await bankConnectionsIn(household))[0]?.status).toBe('error');
      // The consent code is never exchanged, so the bank's data is never fetched.
      expect(provider.calls).toEqual([]);
    });

    it('creates no account when the person who started it is no longer in the household', async () => {
      const household = await seedHousehold(db.em());
      const member = await addPartner(db.em(), household);
      expect((await startLink(member)).status).toBe(200);
      const state = await startedState(household, member);
      await setRole(household, member, { recordActive: false });
      provider.calls = [];

      const response = await callback(state);

      expect(response.headers['location']).toContain('enableBankingConnection=error');
      expect(await linkedAccountsIn(household)).toEqual([]);
      expect((await connectionsIn(household))[0]?.status).toBe(EnableBankingConnectionStatus.ERROR);
      expect(provider.calls).toEqual([]);
    });

    it('answers a reload of the failed callback with the same error and still creates nothing', async () => {
      const household = await seedHousehold(db.em());
      const member = await addPartner(db.em(), household);
      expect((await startLink(member)).status).toBe(200);
      const state = await startedState(household, member);
      await setRole(household, member, { role: HouseholdRole.VIEWER });
      await callback(state);
      // Promoted again afterwards: the refused attempt stays refused; they start a new link.
      await setRole(household, member, { role: HouseholdRole.MEMBER });

      const reloaded = await callback(state);

      expect(reloaded.headers['location']).toContain('enableBankingConnection=error');
      expect(await linkedAccountsIn(household)).toEqual([]);
    });
  });
});

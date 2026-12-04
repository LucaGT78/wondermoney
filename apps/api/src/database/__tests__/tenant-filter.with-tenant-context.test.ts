import { describe, expect, it } from 'vitest';

import { addAccount, addPartner, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { Account } from '@entity/Account';

import { TENANT_FILTER, withTenantContext } from '../filters/tenant-filter';

/*
 * `withTenantContext` lets worker code read a household as one member sees it. The member's view
 * must hold inside the call and end with it: the caller's EntityManager is never left armed.
 */
describe('withTenantContext', () => {
  const db = useTestDatabase();

  async function household() {
    const em = db.em();
    const seeded = await seedHousehold(em);
    const partner = await addPartner(em, seeded);
    await addAccount(em, seeded, { isPrivate: true, name: 'Owner private' });
    return { partner, seeded };
  }

  it('reads as the member inside the call, and leaves the caller\'s EntityManager unscoped', async () => {
    const { partner, seeded } = await household();
    const em = db.em();

    const seen = await withTenantContext(em, { appuserKey: partner.appuserKey, tenantKey: seeded.tenant.tenantKey }, async (scoped) => (await scoped.find(Account, {})).map((account) => account.accountName));

    expect(seen).toEqual(['Current account']);
    expect(em.getFilterParams(TENANT_FILTER)).toBeUndefined();
    await expect(em.count(Account, {})).resolves.toBe(2);
  });

  it('refuses to run inside an open transaction, whose EntityManager it would arm and leave armed', async () => {
    const { partner, seeded } = await household();
    const em = db.em();

    await em.transactional((tx) => {
      expect(() => withTenantContext(tx, { appuserKey: partner.appuserKey, tenantKey: seeded.tenant.tenantKey }, () => Promise.resolve(null))).toThrow('withTenantContext cannot run inside a transaction');
      expect(tx.getFilterParams(TENANT_FILTER)).toBeUndefined();
      return Promise.resolve();
    });
  });
});

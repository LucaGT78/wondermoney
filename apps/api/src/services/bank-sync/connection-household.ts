import { AppuserTenant } from '@entity/AppuserTenant';
import { BankConnection } from '@entity/BankConnection';
import type { BankConnectionRef } from '@service/bank-providers/types';
import { ConflictError } from '@utils/errors';
import logger from '@utils/logger';

type ConnectionIdentity = Pick<BankConnectionRef, 'appuserId' | 'bankConnectionKey' | 'tenantId'>;

interface HouseholdLookupEm {
  find<T>(entityClass: new (...args: never[]) => T, where: Record<string, unknown>, options?: Record<string, unknown>): Promise<T[]>;
  findOne<T>(entityClass: new (...args: never[]) => T, where: Record<string, unknown>, options?: Record<string, unknown>): Promise<null | T>;
  persist(entity: unknown): { flush(): Promise<void> };
}

const POPULATE = { populate: ['appuserKey.currencyKey'] };

/**
 * The household a bank connection syncs into: the one it was made in (`BankConnection.tenantKey`),
 * and only while its owner is still an active member of it. The owner's current household is never
 * a stand-in: someone who left keeps their old household's accounts and transactions with that
 * household, and a sync bound to wherever they are now would carry those rows along. A connection
 * whose owner left its household fails the run (`ConflictError`, a permanent failure for the sync
 * workers).
 *
 * A connection stored before connections carried a household has none. It is given its owner's
 * household when the owner belongs to exactly one, which is where it has always synced, and keeps
 * it from then on (`adoptOwnersHousehold`). Otherwise it is refused too.
 *
 * The membership comes back with its person's currency, which the sync converts balances into.
 */
export async function connectionHousehold(em: HouseholdLookupEm, connection: ConnectionIdentity, log: Pick<typeof logger, 'info' | 'warn'> = logger): Promise<AppuserTenant> {
  const membership = connection.tenantId == null
    ? await adoptOwnersHousehold(em, connection, log)
    : await em.findOne(AppuserTenant, { appuserKey: connection.appuserId, deletedAt: undefined, recordActive: true, tenantKey: connection.tenantId }, POPULATE);
  if (!membership) {
    log.warn({ appuserKey: connection.appuserId, bankConnectionKey: connection.bankConnectionKey, tenantKey: connection.tenantId ?? null }, 'Bank sync refused: the connection\'s owner is not an active member of its household');
    throw new ConflictError('Bank connection owner is not an active member of its household');
  }
  return membership;
}

/**
 * The household of a connection stored without one: its owner's only active household, written onto
 * the connection so every later sync is bound to it. Null when the owner is in no household or in
 * more than one (nothing says which), or when the stored connection names a household by now and it
 * is not that one.
 */
async function adoptOwnersHousehold(em: HouseholdLookupEm, connection: ConnectionIdentity, log: Pick<typeof logger, 'info'>): Promise<AppuserTenant | null> {
  const memberships = await em.find(AppuserTenant, { appuserKey: connection.appuserId, deletedAt: undefined, recordActive: true }, POPULATE);
  const [membership] = memberships;
  if (!membership || memberships.length !== 1) return null;
  const stored = await em.findOne(BankConnection, { bankConnectionKey: connection.bankConnectionKey }, { filters: false });
  const household = membership.tenantKey.tenantKey;
  if (stored?.tenantKey) return keyOf(stored.tenantKey) === household ? membership : null;
  if (stored) {
    stored.tenantKey = membership.tenantKey;
    await em.persist(stored).flush();
    log.info({ bankConnectionKey: connection.bankConnectionKey, tenantKey: household }, 'Bank connection had no household; gave it its owner\'s only one');
  }
  return membership;
}

function keyOf(tenant: NonNullable<BankConnection['tenantKey']>): number {
  return typeof tenant === 'number' ? tenant : tenant.tenantKey;
}

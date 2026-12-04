import { AppuserTenant } from '@entity/AppuserTenant';
import type { BankConnectionRef } from '@service/bank-providers/types';
import { ConflictError } from '@utils/errors';
import logger from '@utils/logger';

interface MembershipLookupEm {
  findOne(entityClass: typeof AppuserTenant, where: Record<string, unknown>, options?: Record<string, unknown>): Promise<AppuserTenant | null>;
}

/**
 * The household a bank connection syncs into: the one it was made in (`BankConnection.tenantKey`),
 * and only while its owner is still an active member of it. The owner's current household is never
 * a stand-in: someone who left keeps their old household's accounts and transactions with that
 * household, and a sync bound to wherever they are now would carry those rows along. A connection
 * with no household, or whose owner left it, fails the run (`ConflictError`, a permanent failure
 * for the sync workers).
 *
 * The membership comes back with its person's currency, which the sync converts balances into.
 */
export async function connectionHousehold(em: MembershipLookupEm, connection: Pick<BankConnectionRef, 'appuserId' | 'bankConnectionKey' | 'tenantId'>, log: Pick<typeof logger, 'warn'> = logger): Promise<AppuserTenant> {
  const membership = connection.tenantId == null
    ? null
    : await em.findOne(AppuserTenant, { appuserKey: connection.appuserId, deletedAt: undefined, recordActive: true, tenantKey: connection.tenantId }, { populate: ['appuserKey.currencyKey'] });
  if (!membership) {
    log.warn({ appuserKey: connection.appuserId, bankConnectionKey: connection.bankConnectionKey, tenantKey: connection.tenantId ?? null }, 'Bank sync refused: the connection\'s owner is not an active member of its household');
    throw new ConflictError('Bank connection owner is not an active member of its household');
  }
  return membership;
}

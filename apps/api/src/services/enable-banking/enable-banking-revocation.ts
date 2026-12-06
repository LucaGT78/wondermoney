import type { EntityManager } from '@mikro-orm/postgresql';

import { EnableBankingConnection, INSTANCE_CREDENTIAL_REFERENCE } from '@entity/EnableBankingConnection';
import { NotFoundError } from '@utils/errors';
import logger from '@utils/logger';

import { createEnableBankingClient } from './enable-banking-client.service';
import { enableBankingCredentialService } from './enable-banking-credential.service';
import { enableBankingErrorOf } from './enable-banking-error';

/**
 * Local removal is committed first, so an unavailable provider never keeps a feed syncing.
 * A removed row with a session ID is the durable retry record; only a successful DELETE (or
 * an already absent session) clears it. The sweep also handles account deletion and household
 * departure, whose transactions must not wait on a remote service.
 */
export async function revokeDeletedEnableBankingSession(em: EntityManager, connection: EnableBankingConnection): Promise<boolean> {
  if (!connection.deletedAt) return false;
  const sessionId = connection.sessionId;
  if (!sessionId) return true;

  try {
    // Retention can erase a retired BYOK key and detach its FK. That never turns an old
    // connection into an instance-credential connection; its paired row keeps the provenance.
    const reference = connection.bankConnectionKey?.credentialReference;
    if (!connection.enableBankingCredentialKey && reference && reference !== INSTANCE_CREDENTIAL_REFERENCE) {
      throw new Error('Original Enable Banking credential is no longer available');
    }
    const client = createEnableBankingClient(enableBankingCredentialService.decryptForConnection(connection));
    try {
      await client.deleteSession(sessionId);
    } catch (error) {
      const code = enableBankingErrorOf(error)?.code;
      if (!(error instanceof NotFoundError) || code === 'UNAUTHORIZED_ACCESS' || code === 'WRONG_CREDENTIALS_PROVIDED') throw error;
    }
    await em.nativeUpdate(
      EnableBankingConnection,
      { deletedAt: { $ne: null }, enableBankingConnectionKey: connection.enableBankingConnectionKey, sessionId },
      { sessionId: null },
      { filters: false },
    );
    connection.sessionId = undefined;
    return true;
  } catch {
    // Move a failure behind the other pending rows so a missing key or persistent provider
    // refusal cannot starve the bounded sweep. Never log the session ID, key or remote error.
    await em.nativeUpdate(
      EnableBankingConnection,
      { deletedAt: { $ne: null }, enableBankingConnectionKey: connection.enableBankingConnectionKey, sessionId },
      { updatedAt: new Date() },
      { filters: false },
    );
    logger.warn({ enableBankingConnectionKey: connection.enableBankingConnectionKey }, 'Enable Banking session revocation remains pending');
    return false;
  }
}

/** System cleanup across households; live connections are excluded in both query and handler. */
export async function revokeDeletedEnableBankingSessions(em: EntityManager): Promise<{ pending: number; revoked: number }> {
  // At most 20 × the client's 15-second timeout, below the job's ten-minute lease.
  const connections = await em.find(
    EnableBankingConnection,
    { deletedAt: { $ne: null }, sessionId: { $ne: null } },
    { filters: false, limit: 20, orderBy: [{ updatedAt: 'ASC' }, { enableBankingConnectionKey: 'ASC' }], populate: ['bankConnectionKey', 'enableBankingCredentialKey'] },
  );
  const result = { pending: 0, revoked: 0 };
  for (const connection of connections) {
    if (await revokeDeletedEnableBankingSession(em, connection)) result.revoked += 1;
    else result.pending += 1;
  }
  return result;
}

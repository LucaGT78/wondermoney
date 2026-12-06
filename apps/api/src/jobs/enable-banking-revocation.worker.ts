import { DI } from '@app/database/di';
import { revokeDeletedEnableBankingSessions } from '@service/enable-banking/enable-banking-revocation';
import logger from '@utils/logger';

export async function handleEnableBankingRevocationJob(): Promise<void> {
  const result = await revokeDeletedEnableBankingSessions(DI.em);
  logger.info(result, 'Enable Banking session revocation sweep finished');
}

import type { EntityManager } from '@mikro-orm/postgresql';

import { TransactionAttachment } from '@entity/TransactionAttachment';

/**
 * Whether a live attachment row names `key`, in any household: one stored object is one file, and
 * an OCR receipt confirmed after its scanner moved households is named from the new one
 * (`services/privacy/row-erasure.ts`). Whoever removes a stored attachment file asks this first.
 * It answers yes or no and returns no row.
 */
export async function isStorageKeyAttached(em: EntityManager, key: string): Promise<boolean> {
  return (await em.count(TransactionAttachment, { deletedAt: null, storageKey: key }, { filters: false })) > 0;
}

import { describe, expect, it } from 'vitest';

import { addTransaction, seedHousehold } from '@app/__tests__/__helpers__/finance-fixtures';
import { useTestDatabase } from '@app/__tests__/__helpers__/pg-test-db';
import { TransactionAttachment } from '@entity/TransactionAttachment';

import { ATTACHMENT_LIVE_KEY_INDEX, ATTACHMENT_SHARED_KEY_QUERY, missingAttachmentKeyIndexWarning } from '../attachment-key-index-check';

/*
 * The migration that adds the unique index on live attachment keys skips it on a database whose
 * live rows already share a key, and its own warning never reaches the migration log. The
 * migration runner asks this check afterwards and prints what it returns.
 */
describe('the check for the unique index on live attachment keys', () => {
  const db = useTestDatabase({ schema: 'migrations' });
  const execute = (sql: string) => db.em().getConnection().execute(sql);

  it('says nothing when the migrations added the index', async () => {
    expect(await missingAttachmentKeyIndexWarning(db.em())).toBeNull();
  });

  it('warns, with a query that lists the rows sharing a key, when the index is missing', async () => {
    const household = await seedHousehold(db.em());
    const first = await addTransaction(db.em(), household, { amount: -4, date: new Date('2026-07-20T10:00:00.000Z'), status: 'BOOKED' });
    const second = await addTransaction(db.em(), household, { amount: -6, date: new Date('2026-07-21T10:00:00.000Z'), status: 'BOOKED' });
    await execute(`drop index ${ATTACHMENT_LIVE_KEY_INDEX}`);
    try {
      const em = db.em();
      for (const transaction of [first, second]) {
        em.create(TransactionAttachment, { contentType: 'image/png', fileName: 'receipt.png', sizeBytes: 10, storageKey: 'wmattachments/1/shared/receipt.png', tenantKey: household.tenant, transactionKey: transaction, uploadedByAppuserKey: household.appuser }, { partial: true });
      }
      await em.flush();

      const warning = await missingAttachmentKeyIndexWarning(db.em());

      expect(warning).toContain(ATTACHMENT_LIVE_KEY_INDEX);
      expect(warning).toContain(ATTACHMENT_SHARED_KEY_QUERY);
      expect(await db.em().getConnection().execute(ATTACHMENT_SHARED_KEY_QUERY)).toEqual([expect.objectContaining({ storage_key: 'wmattachments/1/shared/receipt.png' })]);
    } finally {
      await execute('delete from transaction_attachment');
      await execute(`create unique index ${ATTACHMENT_LIVE_KEY_INDEX} on transaction_attachment (storage_key) where deleted_at is null`);
    }
  });
});

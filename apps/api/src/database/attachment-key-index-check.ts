import type { EntityManager } from '@mikro-orm/postgresql';

/** The unique index that lets one stored file belong to at most one live attachment. */
export const ATTACHMENT_LIVE_KEY_INDEX = 'transaction_attachment_storage_key_live_unique';

/** Lists the live attachment rows that share a storage key, which keep the index from being added. */
export const ATTACHMENT_SHARED_KEY_QUERY = 'select storage_key, array_agg(transaction_attachment_key order by transaction_attachment_key) as rows'
  + ' from transaction_attachment where deleted_at is null group by storage_key having count(*) > 1';

/**
 * A warning to print after the migrations when `Migration20261205011614` skipped the unique index
 * on live attachment keys because live rows already shared a key, or `null` when the index is
 * there (or the table is not, on a schema not yet migrated that far). The migration's own
 * `raise warning` does not reach the migration log, so this is what tells an operator.
 */
export async function missingAttachmentKeyIndexWarning(em: EntityManager): Promise<null | string> {
  const connection = em.getConnection();
  const [state] = await connection.execute<{ has_index: boolean; has_table: boolean }[]>(
    `select to_regclass('public.transaction_attachment') is not null as has_table,
            exists (select 1 from pg_indexes where schemaname = 'public' and indexname = ?) as has_index`,
    [ATTACHMENT_LIVE_KEY_INDEX],
  );
  if (!state?.has_table || state.has_index) return null;
  return `The unique index ${ATTACHMENT_LIVE_KEY_INDEX} is missing: live attachment rows share a storage key. `
    + `List them with: ${ATTACHMENT_SHARED_KEY_QUERY}; `
    + 'soft-delete all but one row per key (set deleted_at), then create the index: '
    + `create unique index ${ATTACHMENT_LIVE_KEY_INDEX} on transaction_attachment (storage_key) where deleted_at is null`;
}

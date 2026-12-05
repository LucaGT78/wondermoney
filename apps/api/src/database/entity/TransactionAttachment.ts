import type { Rel } from '@mikro-orm/core';
import { Entity, Filter, Index, ManyToOne, PrimaryKey, Property } from '@mikro-orm/decorators/legacy';

import { TENANT_FILTER, tenantScopedCond } from '../filters/tenant-filter';

import { Appuser } from './Appuser';
import { Base } from './BaseEntity';
import { Tenant } from './Tenant';
import { Transaction } from './Transaction';

/**
 * A file (receipt, invoice, warranty) kept with a transaction.
 *
 * The bytes live in the S3-compatible store under a key that starts with the household's tenant
 * key and a random id (`services/transaction/transaction-attachment.service.ts`); this row holds
 * only the metadata. Reads are always through a short-lived presigned URL, never a public object
 * URL, so the store can stay private.
 *
 * Scoped to the household. A row is created only for a key the API issued for that transaction
 * (`TransactionAttachmentUpload`) or generated itself (the OCR receipt copy), and one stored object
 * belongs to at most one live row. Deleting one soft-deletes the row and removes the object unless
 * another live row still names it; the file is never reachable from another household, whatever
 * key a client sends back.
 */
@Entity({ tableName: 'transaction_attachment' })
@Filter({ args: false, cond: tenantScopedCond, default: true, name: TENANT_FILTER })
@Index({ name: 'transaction_attachment_storage_key_index', properties: ['storageKey'] })
@Index({ properties: ['transactionKey'] })
@Index({
  expression: 'CREATE UNIQUE INDEX transaction_attachment_storage_key_live_unique ON transaction_attachment (storage_key) WHERE deleted_at IS NULL',
  name: 'transaction_attachment_storage_key_live_unique',
})
export class TransactionAttachment extends Base {
  @Property({ length: 255 })
  fileName!: string;

  @Property({ length: 512 })
  storageKey!: string;

  /** The type found in the file's bytes, not the one the client declared. */
  @Property({ length: 100 })
  contentType!: string;

  @Property()
  sizeBytes!: number;

  @ManyToOne({ cascade: [], entity: () => Tenant, fieldName: 'tenant_key' })
  tenantKey!: Rel<Tenant>;

  @PrimaryKey()
  transactionAttachmentKey!: number;

  @ManyToOne({ cascade: [], deleteRule: 'cascade', entity: () => Transaction, fieldName: 'transaction_key' })
  transactionKey!: Rel<Transaction>;

  @ManyToOne({ cascade: [], entity: () => Appuser, fieldName: 'uploaded_by_appuser_key' })
  uploadedByAppuserKey!: Rel<Appuser>;
}

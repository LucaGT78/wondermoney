import type { Rel } from '@mikro-orm/core';
import { Entity, Filter, Index, ManyToOne, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/legacy';

import { TENANT_FILTER, tenantScopedCond } from '../filters/tenant-filter';

import { Appuser } from './Appuser';
import { Base } from './BaseEntity';
import { Tenant } from './Tenant';
import { Transaction } from './Transaction';

/**
 * An attachment upload the API issued and has not yet confirmed: the storage key, the transaction
 * it was issued for, the member who asked for it, and the deadline to confirm it.
 *
 * The confirm step accepts a client-sent key only when it matches one of these rows for the same
 * transaction, member and household, unexpired, and deletes the row as it creates the attachment,
 * so each issued key becomes at most one attachment, on the transaction it was issued for
 * (`services/transaction/transaction-attachment.service.ts`). Rows past their deadline go with
 * their file in the daily retention purge (`purgeExpiredAttachmentUploads`), a deleted account's
 * at once, and a household's with it, by its foreign keys.
 */
@Entity({ tableName: 'transaction_attachment_upload' })
@Filter({ args: false, cond: tenantScopedCond, default: true, name: TENANT_FILTER })
@Index({ name: 'transaction_attachment_upload_tenant_key_expires_at_index', properties: ['tenantKey', 'expiresAt'] })
@Index({ properties: ['transactionKey'] })
@Index({ properties: ['appuserKey'] })
export class TransactionAttachmentUpload extends Base {
  @ManyToOne({ cascade: [], deleteRule: 'cascade', entity: () => Appuser, fieldName: 'appuser_key' })
  appuserKey!: Rel<Appuser>;

  /**
   * The deadline to confirm the key: the presigned PUT's lifetime plus a grace period
   * (`TRANSACTION_ATTACHMENT_CONFIRM_GRACE_SECONDS`), for an upload that finishes late.
   */
  @Property({ columnType: 'timestamptz' })
  expiresAt!: Date;

  @Property({ length: 512 })
  @Unique({ name: 'transaction_attachment_upload_storage_key_unique' })
  storageKey!: string;

  @ManyToOne({ cascade: [], entity: () => Tenant, fieldName: 'tenant_key' })
  tenantKey!: Rel<Tenant>;

  @PrimaryKey()
  transactionAttachmentUploadKey!: number;

  @ManyToOne({ cascade: [], deleteRule: 'cascade', entity: () => Transaction, fieldName: 'transaction_key' })
  transactionKey!: Rel<Transaction>;
}

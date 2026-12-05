import type { Rel } from '@mikro-orm/core';
import { Entity, Filter, Index, ManyToOne, PrimaryKey, Property, Unique } from '@mikro-orm/decorators/legacy';

import { TENANT_FILTER, tenantScopedCond } from '../filters/tenant-filter';

import { Appuser } from './Appuser';
import { Base } from './BaseEntity';
import { Tenant } from './Tenant';
import { Transaction } from './Transaction';

/**
 * An attachment upload the API issued and has not yet confirmed: the storage key, the transaction
 * it was issued for, the member who asked for it, and when its presigned PUT stops working.
 *
 * The confirm step accepts a client-sent key only when it matches one of these rows for the same
 * transaction, member and household, unexpired, and deletes the row as it creates the attachment,
 * so each issued key becomes at most one attachment, on the transaction it was issued for
 * (`services/transaction/transaction-attachment.service.ts`). Expired rows are removed when the
 * household asks for its next upload, and with the household by its foreign keys.
 */
@Entity({ tableName: 'transaction_attachment_upload' })
@Filter({ args: false, cond: tenantScopedCond, default: true, name: TENANT_FILTER })
@Index({ name: 'transaction_attachment_upload_tenant_key_expires_at_index', properties: ['tenantKey', 'expiresAt'] })
@Index({ properties: ['transactionKey'] })
@Index({ properties: ['appuserKey'] })
export class TransactionAttachmentUpload extends Base {
  @ManyToOne({ cascade: [], deleteRule: 'cascade', entity: () => Appuser, fieldName: 'appuser_key' })
  appuserKey!: Rel<Appuser>;

  /** When the presigned PUT stops working; the key cannot be confirmed after it. */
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

import { Migration } from '@mikro-orm/migrations';

/**
 * Binds attachment uploads to the transaction they were issued for.
 *
 * - `transaction_attachment_upload` records each upload URL the API issues (key, transaction,
 *   member, household, expiry); confirming a client's key needs a matching unexpired row.
 * - `transaction_attachment_storage_key_live_unique` lets one stored object belong to at most one
 *   live attachment. A database whose live rows already share a key cannot take it, and this
 *   migration changes no rows: there it skips the index with a warning, and the API's own checks
 *   (an issued upload is used once, and a key any row names is refused) keep new rows unique.
 *   Once those rows are resolved, the same `create unique index` adds it by hand.
 */
export class Migration20261205011614 extends Migration {

  override name = 'Migration20261205011614';

  override up(): void | Promise<void> {
    this.addSql(`create table "transaction_attachment_upload" ("transaction_attachment_upload_key" serial primary key, "created_at" timestamptz not null, "deleted_at" timestamptz null, "updated_at" timestamptz not null, "appuser_key" int not null, "expires_at" timestamptz not null, "storage_key" varchar(512) not null, "tenant_key" int not null, "transaction_key" int not null);`);
    this.addSql(`alter table "transaction_attachment_upload" add constraint "transaction_attachment_upload_storage_key_unique" unique ("storage_key");`);
    this.addSql(`create index "transaction_attachment_upload_appuser_key_index" on "transaction_attachment_upload" ("appuser_key");`);
    this.addSql(`create index "transaction_attachment_upload_transaction_key_index" on "transaction_attachment_upload" ("transaction_key");`);
    this.addSql(`create index "transaction_attachment_upload_tenant_key_expires_at_index" on "transaction_attachment_upload" ("tenant_key", "expires_at");`);

    this.addSql(`do $$
begin
  if exists (select 1 from transaction_attachment where deleted_at is null group by storage_key having count(*) > 1) then
    raise warning 'transaction_attachment has live rows that share a storage_key; skipping transaction_attachment_storage_key_live_unique';
  else
    create unique index transaction_attachment_storage_key_live_unique on transaction_attachment (storage_key) where deleted_at is null;
  end if;
end $$;`);

    this.addSql(`alter table "transaction_attachment_upload" add constraint "transaction_attachment_upload_appuser_key_foreign" foreign key ("appuser_key") references "appuser" ("appuser_key") on delete cascade;`);
    this.addSql(`alter table "transaction_attachment_upload" add constraint "transaction_attachment_upload_tenant_key_foreign" foreign key ("tenant_key") references "tenant" ("tenant_key");`);
    this.addSql(`alter table "transaction_attachment_upload" add constraint "transaction_attachment_upload_transaction_key_foreign" foreign key ("transaction_key") references "transaction" ("transaction_key") on delete cascade;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`drop table if exists "transaction_attachment_upload" cascade;`);

    this.addSql(`drop index if exists "transaction_attachment_storage_key_live_unique";`);
  }

}

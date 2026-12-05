import { Migration } from '@mikro-orm/migrations';

export class Migration20261205171856 extends Migration {

  override name = 'Migration20261205171856';

  override up(): void | Promise<void> {
    this.addSql(`alter table "account" add "bank_unavailable_since" timestamptz null;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "account" drop column "bank_unavailable_since";`);
  }

}

import { Migration } from '@mikro-orm/migrations';

export class Migration20261203201939 extends Migration {

  override name = 'Migration20261203201939';

  override up(): void | Promise<void> {
    this.addSql(`alter table "enable_banking_credential" add "certificate_pem" text null;`);
  }

  override down(): void | Promise<void> {
    this.addSql(`alter table "enable_banking_credential" drop column "certificate_pem";`);
  }

}

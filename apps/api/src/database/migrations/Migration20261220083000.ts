import { Migration } from '@mikro-orm/migrations';

export class Migration20261220083000 extends Migration {
  override name = 'Migration20261220083000';

  override up(): void | Promise<void> {
    this.addSql('alter table "account" add "closed_at" timestamptz null;');
    this.addSql('alter table "account" add "opened_at" timestamptz null;');
  }

  override down(): void | Promise<void> {
    this.addSql('alter table "account" drop column "closed_at";');
    this.addSql('alter table "account" drop column "opened_at";');
  }
}

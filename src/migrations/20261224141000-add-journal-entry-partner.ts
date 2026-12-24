import { MigrationInterface, QueryRunner } from 'typeorm';

const JOURNAL = 'journal_entries_finance';

/**
 * Đối tượng của bút toán (`partner_id`, trỏ về `business_partners_management`). Bút toán sinh từ chứng từ nhận
 * đối tượng của chứng từ; các dòng 131/331 của bút toán lấy theo cột này mỗi lần ghi lại dòng.
 * Chỉ thêm cột, bút toán cũ để `NULL` và điền bằng script riêng.
 */
export class AddJournalEntryPartner20261224141000 implements MigrationInterface {
  name = 'AddJournalEntryPartner20261224141000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "${JOURNAL}" ADD COLUMN IF NOT EXISTS "partner_id" uuid`,
    );
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_${JOURNAL}_partner_id"
        ON "${JOURNAL}" ("partner_id") WHERE "partner_id" IS NOT NULL
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "IDX_${JOURNAL}_partner_id"`);
    await q.query(
      `ALTER TABLE "${JOURNAL}" DROP COLUMN IF EXISTS "partner_id"`,
    );
  }
}

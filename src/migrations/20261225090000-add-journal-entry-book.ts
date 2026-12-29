import { MigrationInterface, QueryRunner } from 'typeorm';

const ENTRIES = 'journal_entries_finance';
const LINES = 'journal_entry_lines_finance';
const LIVE = `"is_deleted" = false AND "source_id" IS NOT NULL AND "status" IN ('PENDING', 'POSTED')`;

/**
 * Mỗi bút toán chỉ thuộc một sổ (KINDU-6226). `journal_entries_finance.invoice_flag`: 1 sổ có hóa đơn,
 * 0 sổ không hóa đơn, null khi chưa rõ hoặc bút toán cũ còn trộn hai sổ. Một chứng từ nguồn được có một
 * bút toán còn sống cho mỗi sổ. Bút toán cũ mà mọi dòng cùng một cờ thì điền cờ theo dòng; bút toán trộn
 * giữ null, lượt đồng bộ sau sẽ dựng lại thành từng sổ nếu chưa duyệt và chưa sửa tay.
 */
export class AddJournalEntryBook20261225090000 implements MigrationInterface {
  name = 'AddJournalEntryBook20261225090000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "${ENTRIES}" ADD COLUMN IF NOT EXISTS "invoice_flag" smallint`,
    );
    await q.query(`
      UPDATE "${ENTRIES}" e SET "invoice_flag" = b."flag"
        FROM (
          SELECT l."entry_id", MIN(l."invoice_flag") AS "flag"
            FROM "${LINES}" l
           GROUP BY l."entry_id"
          HAVING COUNT(*) = COUNT(l."invoice_flag")
             AND MIN(l."invoice_flag") = MAX(l."invoice_flag")
        ) b
       WHERE b."entry_id" = e."id" AND e."invoice_flag" IS NULL
    `);
    await q.query(
      `DROP INDEX IF EXISTS "UQ_journal_entries_finance_live_source"`,
    );
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_journal_entries_finance_live_source"
        ON "${ENTRIES}" ("source_type", "source_id")
       WHERE ${LIVE} AND "invoice_flag" IS NULL
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_journal_entries_finance_live_book"
        ON "${ENTRIES}" ("source_type", "source_id", "invoice_flag")
       WHERE ${LIVE} AND "invoice_flag" IS NOT NULL
    `);
  }

  /** Chỉ lùi được khi không chứng từ nào còn hai bút toán sống; nếu có thì chỉ mục cũ không dựng lại được. */
  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `DROP INDEX IF EXISTS "UQ_journal_entries_finance_live_book"`,
    );
    await q.query(
      `DROP INDEX IF EXISTS "UQ_journal_entries_finance_live_source"`,
    );
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_journal_entries_finance_live_source"
        ON "${ENTRIES}" ("source_type", "source_id") WHERE ${LIVE}
    `);
    await q.query(
      `ALTER TABLE "${ENTRIES}" DROP COLUMN IF EXISTS "invoice_flag"`,
    );
  }
}

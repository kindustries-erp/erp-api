import { MigrationInterface, QueryRunner } from 'typeorm';

const JOURNAL = 'journal_entries_finance';
const JOURNAL_CHECK = `CHK_${JOURNAL}_source_type`;
const OLD_SOURCES = [
  'INVOICE',
  'BANK',
  'CASH',
  'MANUAL',
  'STOCK_ISSUE',
  'GOODS_RECEIPT',
  'STOCK_RECEIPT',
  'STOCK_ADJUSTMENT',
  'SERVICE_CASE',
  'PURCHASE_ACCEPTANCE',
  'GARAGE_PAYMENT',
  'STOCK_TRANSFER',
  'RECEIPT_NO_INVOICE',
  'ASSET_RECEIPT',
  'ASSET_DEPRECIATION',
  'ASSET_MOVEMENT',
];
const PAYROLL_SOURCE = 'PAYROLL_RUN';

/** Sổ nhật ký nhận bút toán lương sinh ra khi chốt kỳ lương (KINDU-7177). */
export class JournalSourcePayrollRun20270104100000 implements MigrationInterface {
  name = 'JournalSourcePayrollRun20270104100000';

  public async up(q: QueryRunner): Promise<void> {
    await this.setCheck(q, [...OLD_SOURCES, PAYROLL_SOURCE]);
  }

  public async down(q: QueryRunner): Promise<void> {
    const [{ count }] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "${JOURNAL}" WHERE "source_type" = '${PAYROLL_SOURCE}'`,
    )) as [{ count: number }];
    if (count > 0) {
      throw new Error(
        `${JOURNAL} còn ${count} bút toán lương, không thu hẹp CHECK được`,
      );
    }
    await this.setCheck(q, OLD_SOURCES);
  }

  private async setCheck(q: QueryRunner, sources: string[]): Promise<void> {
    const list = sources.map((source) => `'${source}'`).join(', ');
    await q.query(
      `ALTER TABLE "${JOURNAL}" DROP CONSTRAINT IF EXISTS "${JOURNAL_CHECK}"`,
    );
    await q.query(
      `ALTER TABLE "${JOURNAL}" ADD CONSTRAINT "${JOURNAL_CHECK}" CHECK ("source_type" IN (${list}))`,
    );
  }
}

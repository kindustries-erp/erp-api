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
];
const NEW_SOURCES = [...OLD_SOURCES, 'STOCK_TRANSFER'];

const sourceList = (sources: string[]) =>
  sources.map((source) => `'${source}'`).join(', ');

/** Sổ nhật ký nhận thêm nguồn phiếu điều chuyển kho giữa hai chi nhánh Garage (`STOCK_TRANSFER`). */
export class JournalSourceStockTransfer20261225170000 implements MigrationInterface {
  name = 'JournalSourceStockTransfer20261225170000';

  public async up(q: QueryRunner): Promise<void> {
    await this.setCheck(q, NEW_SOURCES);
  }

  public async down(q: QueryRunner): Promise<void> {
    const [{ count }] = (await q.query(
      `SELECT count(*)::int AS count FROM "${JOURNAL}"
        WHERE "source_type" = 'STOCK_TRANSFER'`,
    )) as [{ count: number }];
    if (count > 0) {
      throw new Error(
        `${JOURNAL} còn ${count} bút toán của phiếu điều chuyển, không thu hẹp CHECK được`,
      );
    }
    await this.setCheck(q, OLD_SOURCES);
  }

  private async setCheck(q: QueryRunner, sources: string[]): Promise<void> {
    await q.query(
      `ALTER TABLE "${JOURNAL}" DROP CONSTRAINT IF EXISTS "${JOURNAL_CHECK}"`,
    );
    await q.query(
      `ALTER TABLE "${JOURNAL}" ADD CONSTRAINT "${JOURNAL_CHECK}" CHECK ("source_type" IN (${sourceList(sources)}))`,
    );
  }
}

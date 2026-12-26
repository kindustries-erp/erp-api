import { MigrationInterface, QueryRunner } from 'typeorm';

const JOURNAL = 'journal_entries_finance';
const JOURNAL_CHECK = `CHK_${JOURNAL}_source_type`;
const RULES = 'account_classification_rules';
const ACCOUNTS = 'chart_of_accounts_management';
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
];
/** Đánh dấu quy tắc do migration này đổi, để `down` chỉ trả lại đúng quy tắc đó. */
const SWITCH_MARK = 'assetPurchaseSwitchedTo331';
const ASSET_SOURCES = ['ASSET_RECEIPT', 'ASSET_DEPRECIATION', 'ASSET_MOVEMENT'];

/**
 * Sổ nhật ký nhận ba nguồn tài sản (KINDU-6385): ghi tăng, khấu hao và phân bổ, biến động (điều chuyển, thanh lý).
 * Phiếu chi mua tài sản đổi từ Nợ 211 sang Nợ 331, vì tài sản đã ghi tăng lúc nhận. Chỉ đổi quy tắc còn đúng
 * giá trị gốc 211; quy tắc kế toán đã tự sửa thì giữ nguyên.
 */
export class JournalSourceFixedAssets20261226110000 implements MigrationInterface {
  name = 'JournalSourceFixedAssets20261226110000';

  public async up(q: QueryRunner): Promise<void> {
    await this.setCheck(q, [...OLD_SOURCES, ...ASSET_SOURCES]);
    await this.switchPurchaseDebit(q, '211', '331', {
      extra: `r."extra_data" || jsonb_build_object('${SWITCH_MARK}', true)`,
      only: '',
    });
  }

  public async down(q: QueryRunner): Promise<void> {
    const [{ count }] = (await q.query(
      `SELECT count(*)::int AS "count" FROM "${JOURNAL}" WHERE "source_type" IN (${this.list(ASSET_SOURCES)})`,
    )) as [{ count: number }];
    if (count > 0) {
      throw new Error(
        `${JOURNAL} còn ${count} bút toán tài sản, không thu hẹp CHECK được`,
      );
    }
    await this.switchPurchaseDebit(q, '331', '211', {
      extra: `r."extra_data" - '${SWITCH_MARK}'`,
      only: ` AND r."extra_data" ? '${SWITCH_MARK}'`,
    });
    await this.setCheck(q, OLD_SOURCES);
  }

  private async switchPurchaseDebit(
    q: QueryRunner,
    from: string,
    to: string,
    { extra, only }: { extra: string; only: string },
  ): Promise<void> {
    await q.query(
      `UPDATE "${RULES}" r
          SET "debit_account_id" = n."id", "updated_at" = now(), "extra_data" = ${extra}
         FROM "${ACCOUNTS}" o, "${ACCOUNTS}" n
        WHERE r."scope" = 'CASHFLOW' AND r."direction" = 'OUT'
          AND r."classification_code" = 'INVESTING:ASSET_PURCHASE'
          AND r."is_deleted" = false${only}
          AND o."id" = r."debit_account_id" AND o."account_code" = $1
          AND n."account_code" = $2 AND n."is_deleted" = false`,
      [from, to],
    );
  }

  private list(sources: string[]): string {
    return sources.map((source) => `'${source}'`).join(', ');
  }

  private async setCheck(q: QueryRunner, sources: string[]): Promise<void> {
    await q.query(
      `ALTER TABLE "${JOURNAL}" DROP CONSTRAINT IF EXISTS "${JOURNAL_CHECK}"`,
    );
    await q.query(
      `ALTER TABLE "${JOURNAL}" ADD CONSTRAINT "${JOURNAL_CHECK}" CHECK ("source_type" IN (${this.list(sources)}))`,
    );
  }
}

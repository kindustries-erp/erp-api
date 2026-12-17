import { MigrationInterface, QueryRunner } from 'typeorm';

import {
  dedupeKeyOf,
  statementKey,
} from '../v2/modules/cashflow-vouchers-management/helpers/statement-import.helper';

const TABLE = 'cashflow_vouchers_management';
const INDEX = 'UQ_cashflow_vouchers_management_dedupe_key';

type Row = {
  id: string;
  accountId: string;
  referenceNumber: string | null;
  transactedAt: Date;
  debitAmount: string;
  creditAmount: string;
  description: string | null;
};

/**
 * Chống trùng sao kê ở DB: cột `dedupe_key` + unique từng phần theo tài khoản.
 * Backfill dòng import/legacy cũ bằng đúng `statementKey` của import; dòng giống hệt nhau
 * được đánh hậu tố `#n` theo thứ tự tạo để không vi phạm unique. Phiếu tạo tay để null.
 */
export class AddCashflowVouchersDedupeKey20261215100000 implements MigrationInterface {
  name = 'AddCashflowVouchersDedupeKey20261215100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "${TABLE}" ADD COLUMN IF NOT EXISTS "dedupe_key" varchar(512) NULL`,
    );
    const rows = (await queryRunner.query(
      `SELECT id, COALESCE(bank_account_id, cash_book_id)::text AS "accountId",
              reference_number AS "referenceNumber", transacted_at AS "transactedAt",
              debit_amount AS "debitAmount", credit_amount AS "creditAmount", description
         FROM "${TABLE}"
        WHERE is_deleted = false AND source <> 'MANUAL' AND transacted_at IS NOT NULL
          AND COALESCE(bank_account_id, cash_book_id) IS NOT NULL
        ORDER BY created_at, id`,
    )) as Row[];

    const counts = new Map<string, number>();
    const updates: { id: string; key: string }[] = [];
    for (const r of rows) {
      const base = `${r.accountId}|${statementKey(r)}`;
      const n = counts.get(base) ?? 0;
      counts.set(base, n + 1);
      updates.push({ id: r.id, key: dedupeKeyOf(statementKey(r), n) });
    }
    for (let i = 0; i < updates.length; i += 500) {
      const chunk = updates.slice(i, i + 500);
      await queryRunner.query(
        `UPDATE "${TABLE}" t SET dedupe_key = v.key
           FROM (SELECT unnest($1::uuid[]) AS id, unnest($2::text[]) AS key) v
          WHERE t.id = v.id`,
        [chunk.map((c) => c.id), chunk.map((c) => c.key)],
      );
    }
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "${INDEX}"
         ON "${TABLE}" ((COALESCE(bank_account_id, cash_book_id)), dedupe_key)
         WHERE is_deleted = false AND dedupe_key IS NOT NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "${INDEX}"`);
    await queryRunner.query(
      `ALTER TABLE "${TABLE}" DROP COLUMN IF EXISTS "dedupe_key"`,
    );
  }
}

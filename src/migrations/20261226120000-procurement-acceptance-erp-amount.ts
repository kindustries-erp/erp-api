import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'proc_order_acceptances_erp';

/**
 * Giá gốc của lần nhận tài sản (đã gồm phần chi phí kèm theo chia vào). Chốt lúc nhận để tổng các lần nhận
 * đúng bằng tiền dòng, và bút toán ghi tăng khớp với giá gốc trên thẻ tài sản. Dòng dịch vụ để trống.
 */
export class ProcurementAcceptanceErpAmount20261226120000 implements MigrationInterface {
  name = 'ProcurementAcceptanceErpAmount20261226120000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "${TABLE}" ADD COLUMN IF NOT EXISTS "amount" numeric(18,2)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "${TABLE}" DROP COLUMN IF EXISTS "amount"`);
  }
}

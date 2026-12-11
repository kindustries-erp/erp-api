import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'cashflow_invoice_links';

/**
 * Tạo `cashflow_invoice_links`: link dòng tiền v2 ↔ hóa đơn, chỉ để tra cứu (không cấn trừ).
 * Không backfill từ `erp_invoice_voucher_netoff`; màn hình đọc union hai nguồn.
 */
export class CreateCashflowInvoiceLinks20261210102000 implements MigrationInterface {
  name = 'CreateCashflowInvoiceLinks20261210102000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "${TABLE}" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        "cashflow_voucher_id" uuid NOT NULL,
        "invoice_id" uuid NOT NULL,
        "link_source" varchar(20) NOT NULL DEFAULT 'MANUAL',
        "note" text,
        "created_by" varchar(255),
        CONSTRAINT "PK_476ebc7de15f8a460c6ec815165" PRIMARY KEY ("id"),
        CONSTRAINT "FK_cashflow_invoice_links_voucher_id"
          FOREIGN KEY ("cashflow_voucher_id")
          REFERENCES "cashflow_vouchers_management"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_cashflow_invoice_links_invoice_id"
          FOREIGN KEY ("invoice_id") REFERENCES "erp_invoices"("id")
      )
    `);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_4c42d71ef4e4968d9e28037d9c" ON "${TABLE}" ("cashflow_voucher_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_8a7c01465bc4e47b90d3a2d9af" ON "${TABLE}" ("invoice_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_9f2c25b6fd35881ed242b83227" ON "${TABLE}" ("is_deleted")`,
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_cashflow_invoice_links_active_pair"
        ON "${TABLE}" ("cashflow_voucher_id", "invoice_id")
        WHERE "is_deleted" = false
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "${TABLE}"`);
  }
}

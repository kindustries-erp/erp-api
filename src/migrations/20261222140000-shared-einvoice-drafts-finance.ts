import { MigrationInterface, QueryRunner } from 'typeorm';

const OLD = 'case_einvoice_drafts_garage';
const NEW = 'einvoice_drafts_finance';

/**
 * Bảng nháp hóa đơn SInvoice dùng chung: đổi tên `case_einvoice_drafts_garage` thành `einvoice_drafts_finance`,
 * `case_id` thành cặp `document_type` + `document_id` (dữ liệu cũ là `GARAGE_CASE`), thêm cột cho danh sách chung.
 * Không còn FK tới phiếu vì chứng từ có nhiều loại. `down` từ chối khi đã có nháp không thuộc garage.
 */
export class SharedEinvoiceDraftsFinance20261222140000 implements MigrationInterface {
  name = 'SharedEinvoiceDraftsFinance20261222140000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "${OLD}" RENAME TO "${NEW}"`);
    await q.query(`ALTER TABLE "${NEW}" DROP CONSTRAINT "FK_${OLD}_case"`);
    await q.query(`ALTER TABLE "${NEW}" DROP CONSTRAINT "CHK_${OLD}_role"`);
    for (const c of ['PK_%', 'UQ_%_uuid', 'CHK_%_status'])
      await q.query(
        `ALTER TABLE "${NEW}" RENAME CONSTRAINT "${c.replace('%', OLD)}" TO "${c.replace('%', NEW)}"`,
      );
    await q.query(
      `ALTER TABLE "${NEW}" RENAME COLUMN "case_id" TO "document_id"`,
    );
    await q.query(
      `ALTER INDEX "IDX_${OLD}_case" RENAME TO "IDX_${NEW}_document"`,
    );
    await q.query(`ALTER TABLE "${NEW}"
      ADD COLUMN "document_type" varchar(40) NOT NULL DEFAULT 'GARAGE_CASE',
      ADD COLUMN "document_code" varchar(100),
      ADD COLUMN "branch_id" uuid,
      ADD COLUMN "buyer_name" varchar(400),
      ADD COLUMN "buyer_tax_code" varchar(20)`);
    await q.query(
      `ALTER TABLE "${NEW}" ALTER COLUMN "document_type" DROP DEFAULT`,
    );
    await q.query(`UPDATE "${NEW}" d
      SET "document_code" = c."case_code",
          "branch_id" = c."branch_id",
          "buyer_name" = COALESCE(d."request_payload"->'buyerInfo'->>'buyerLegalName',
                                  d."request_payload"->'buyerInfo'->>'buyerName'),
          "buyer_tax_code" = d."request_payload"->'buyerInfo'->>'buyerTaxCode'
      FROM "cases_garage" c WHERE c."id" = d."document_id"`);
    await q.query(`DROP INDEX "UQ_${OLD}_live"`);
    await q.query(`CREATE UNIQUE INDEX "UQ_${NEW}_live"
      ON "${NEW}" ("document_type", "document_id", "buyer_role")
      WHERE "is_deleted" = false AND "status" <> 'FAILED'`);
    await q.query(
      `CREATE INDEX "IDX_${NEW}_created_at" ON "${NEW}" ("created_at" DESC)`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    const [{ n }] = (await q.query(
      `SELECT count(*)::int AS n FROM "${NEW}" WHERE "document_type" <> 'GARAGE_CASE'`,
    )) as Array<{ n: number }>;
    if (n > 0)
      throw new Error(
        `Còn ${n} nháp không thuộc phiếu garage trong ${NEW}, không hoàn tác được mà không mất dữ liệu.`,
      );
    await q.query(`DROP INDEX "IDX_${NEW}_created_at"`);
    await q.query(`DROP INDEX "UQ_${NEW}_live"`);
    await q.query(`ALTER TABLE "${NEW}"
      DROP COLUMN "document_type", DROP COLUMN "document_code", DROP COLUMN "branch_id",
      DROP COLUMN "buyer_name", DROP COLUMN "buyer_tax_code"`);
    await q.query(
      `ALTER INDEX "IDX_${NEW}_document" RENAME TO "IDX_${OLD}_case"`,
    );
    await q.query(
      `ALTER TABLE "${NEW}" RENAME COLUMN "document_id" TO "case_id"`,
    );
    for (const c of ['PK_%', 'UQ_%_uuid', 'CHK_%_status'])
      await q.query(
        `ALTER TABLE "${NEW}" RENAME CONSTRAINT "${c.replace('%', NEW)}" TO "${c.replace('%', OLD)}"`,
      );
    await q.query(`ALTER TABLE "${NEW}" ADD CONSTRAINT "CHK_${OLD}_role"
      CHECK ("buyer_role" IN ('CUSTOMER', 'INSURER'))`);
    await q.query(`ALTER TABLE "${NEW}" ADD CONSTRAINT "FK_${OLD}_case"
      FOREIGN KEY ("case_id") REFERENCES "cases_garage"("id") ON DELETE CASCADE`);
    await q.query(`CREATE UNIQUE INDEX "UQ_${OLD}_live" ON "${NEW}" ("case_id", "buyer_role")
      WHERE "is_deleted" = false AND "status" <> 'FAILED'`);
    await q.query(`ALTER TABLE "${NEW}" RENAME TO "${OLD}"`);
  }
}

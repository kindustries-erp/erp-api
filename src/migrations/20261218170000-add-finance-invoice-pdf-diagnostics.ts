import { MigrationInterface, QueryRunner } from 'typeorm';

const TABLE = 'finance_invoices';
const INDEX = 'IDX_finance_invoices_pdf_backfill';

/** Mẫu `pdf_error` cần người dùng tải tay: WAF, captcha, cần phiên, thiếu adapter hoặc mã tra cứu. */
export const MANUAL_PDF_ERROR_PATTERNS = [
  '%WAF%',
  '%Cloudflare%',
  '%Captcha%',
  '%xác thực phiên%',
  '%Chưa có adapter%',
  '%Không có XML%',
  '%Thiếu mã%',
];

/** Mẫu `pdf_error` khi cổng NCC báo không có hóa đơn. */
export const NOT_FOUND_PDF_ERROR_PATTERNS = ['%Không tìm thấy hóa đơn%'];

const anyLike = (patterns: string[]) =>
  patterns.map((p) => `"pdf_error" ILIKE '${p}'`).join(' OR ');

/**
 * Cột chẩn đoán tải PDF gốc trên `finance_invoices` (chỉ V2) và index cho job tải bù.
 * Backfill phân loại cho hóa đơn đang lỗi theo mẫu chuỗi `pdf_error` đã biết.
 */
export class AddFinanceInvoicePdfDiagnostics20261218170000 implements MigrationInterface {
  name = 'AddFinanceInvoicePdfDiagnostics20261218170000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "${TABLE}"
        ADD COLUMN IF NOT EXISTS "pdf_fail_kind" varchar(16),
        ADD COLUMN IF NOT EXISTS "pdf_attempts" int NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS "pdf_attempted_at" timestamptz
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "${INDEX}"
        ON "${TABLE}" ("direction", "invoice_date" DESC)
        WHERE "pdf_file_key" IS NULL AND "is_deleted" = false
    `);
    await queryRunner.query(`
      UPDATE "${TABLE}" SET
        "pdf_fail_kind" = CASE
          WHEN ${anyLike(NOT_FOUND_PDF_ERROR_PATTERNS)} THEN 'not_found'
          WHEN ${anyLike(MANUAL_PDF_ERROR_PATTERNS)} THEN 'manual'
          ELSE 'retryable'
        END,
        "pdf_attempts" = GREATEST("pdf_attempts", 1),
        "pdf_attempted_at" = COALESCE("pdf_attempted_at", "updated_at")
      WHERE "pdf_source" = 'failed' AND "pdf_fail_kind" IS NULL
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "${INDEX}"`);
    await queryRunner.query(`
      ALTER TABLE "${TABLE}"
        DROP COLUMN IF EXISTS "pdf_attempted_at",
        DROP COLUMN IF EXISTS "pdf_attempts",
        DROP COLUMN IF EXISTS "pdf_fail_kind"
    `);
  }
}

import { MigrationInterface, QueryRunner } from 'typeorm';

const PARTNERS = 'business_partners_management';
const SCOPES = 'business_partner_scopes_management';
const LINKS = 'business_partner_links_management';
const JOURNAL_LINES = 'journal_entry_lines_finance';
const GARAGE_CUSTOMERS = 'garage_customers';

/**
 * Danh mục đối tác dùng chung theo phân hệ.
 * - `business_partner_scopes_management`: một đối tác thuộc một hay nhiều phân hệ, mỗi phân hệ giữ vai trò
 *   và mã riêng (`account_key` + `local_code` là khóa khách trên phiếu Garage).
 * - `business_partner_links_management`: liên kết hai đối tác (cùng một đối tượng hoặc có liên quan), không gộp.
 * - `journal_entry_lines_finance.partner_id`: đối tượng của dòng 131/331.
 * - `garage_customers.business_partner_id`: khách Garage trỏ về danh mục gốc.
 * Chỉ thêm cấu trúc, không ghi dữ liệu; dữ liệu cũ nhập bằng script riêng.
 */
export class CreateBusinessPartnerScopesLinks20261224140000 implements MigrationInterface {
  name = 'CreateBusinessPartnerScopesLinks20261224140000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${SCOPES}" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "partner_id" uuid NOT NULL,
        "group_key" varchar(30) NOT NULL,
        "role" varchar(20) NOT NULL DEFAULT 'CUSTOMER',
        "account_key" varchar(50),
        "local_code" varchar(255),
        "extra_data" jsonb NOT NULL DEFAULT '{}',
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_${SCOPES}" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_${SCOPES}_role" CHECK ("role" IN ('CUSTOMER', 'VENDOR', 'BOTH')),
        CONSTRAINT "FK_${SCOPES}_partner"
          FOREIGN KEY ("partner_id") REFERENCES "${PARTNERS}"("id")
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_${SCOPES}_partner_group"
        ON "${SCOPES}" ("partner_id", "group_key") WHERE "is_deleted" = false
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_${SCOPES}_local_key"
        ON "${SCOPES}" ("group_key", COALESCE("account_key", ''), "local_code")
        WHERE "is_deleted" = false AND "local_code" IS NOT NULL
    `);
    await q.query(`
      CREATE TABLE IF NOT EXISTS "${LINKS}" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "partner_id" uuid NOT NULL,
        "related_partner_id" uuid NOT NULL,
        "link_type" varchar(20) NOT NULL DEFAULT 'SAME_ENTITY',
        "note" text,
        "created_by" uuid,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_${LINKS}" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_${LINKS}_type" CHECK ("link_type" IN ('SAME_ENTITY', 'RELATED')),
        CONSTRAINT "CHK_${LINKS}_ordered" CHECK ("partner_id" < "related_partner_id"),
        CONSTRAINT "FK_${LINKS}_partner"
          FOREIGN KEY ("partner_id") REFERENCES "${PARTNERS}"("id"),
        CONSTRAINT "FK_${LINKS}_related"
          FOREIGN KEY ("related_partner_id") REFERENCES "${PARTNERS}"("id")
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "UQ_${LINKS}_pair"
        ON "${LINKS}" ("partner_id", "related_partner_id") WHERE "is_deleted" = false
    `);
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_${LINKS}_related"
        ON "${LINKS}" ("related_partner_id") WHERE "is_deleted" = false
    `);
    await q.query(
      `ALTER TABLE "${JOURNAL_LINES}" ADD COLUMN IF NOT EXISTS "partner_id" uuid`,
    );
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_${JOURNAL_LINES}_partner_id"
        ON "${JOURNAL_LINES}" ("partner_id") WHERE "partner_id" IS NOT NULL
    `);
    await q.query(
      `ALTER TABLE "${GARAGE_CUSTOMERS}" ADD COLUMN IF NOT EXISTS "business_partner_id" uuid`,
    );
    await q.query(`
      CREATE INDEX IF NOT EXISTS "IDX_${GARAGE_CUSTOMERS}_business_partner_id"
        ON "${GARAGE_CUSTOMERS}" ("business_partner_id") WHERE "business_partner_id" IS NOT NULL
    `);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `DROP INDEX IF EXISTS "IDX_${GARAGE_CUSTOMERS}_business_partner_id"`,
    );
    await q.query(
      `ALTER TABLE "${GARAGE_CUSTOMERS}" DROP COLUMN IF EXISTS "business_partner_id"`,
    );
    await q.query(`DROP INDEX IF EXISTS "IDX_${JOURNAL_LINES}_partner_id"`);
    await q.query(
      `ALTER TABLE "${JOURNAL_LINES}" DROP COLUMN IF EXISTS "partner_id"`,
    );
    await q.query(`DROP TABLE IF EXISTS "${LINKS}"`);
    await q.query(`DROP TABLE IF EXISTS "${SCOPES}"`);
  }
}

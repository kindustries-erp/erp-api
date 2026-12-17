import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Phiếu tiếp nhận và bàn giao xe garage (v2):
 * - `vehicle_check_templates_garage`: cấu hình dạng cây (SECTION → ITEM, PHOTO_ANGLE ở gốc).
 * - `vehicle_receptions_garage`: header phiếu; `case_id` nối RO (`cases_garage`), không bắt buộc.
 * - `vehicle_reception_checks_garage`: kết quả từng hạng mục theo lần nhận/giao, lưu lại tên lúc lập phiếu.
 * - `vehicle_reception_photos_garage`: ảnh theo góc, file thật ở `file_attachments`.
 * Dữ liệu cấu hình mặc định seed ở migration 20261203160100.
 */
export class CreateVehicleReceptionsGarage20261203160000 implements MigrationInterface {
  name = 'CreateVehicleReceptionsGarage20261203160000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "vehicle_check_templates_garage" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "kind" character varying(20) NOT NULL,
        "parent_id" uuid,
        "code" character varying(50) NOT NULL,
        "name" character varying(255) NOT NULL,
        "result_type" character varying(20),
        "allow_other_note" boolean NOT NULL DEFAULT false,
        "body_types" text[] NOT NULL DEFAULT '{}',
        "icon" character varying(50),
        "default_result" character varying(10),
        "require_photo_when_ng" boolean NOT NULL DEFAULT false,
        "is_required" boolean NOT NULL DEFAULT false,
        "sort_order" smallint NOT NULL DEFAULT 0,
        "is_active" boolean NOT NULL DEFAULT true,
        "is_system" boolean NOT NULL DEFAULT false,
        "created_by" uuid,
        "updated_by" uuid,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_vehicle_check_templates_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_vehicle_check_templates_garage_parent" FOREIGN KEY ("parent_id")
          REFERENCES "vehicle_check_templates_garage" ("id"),
        CONSTRAINT "CHK_vehicle_check_templates_garage_kind"
          CHECK ("kind" IN ('SECTION', 'ITEM', 'PHOTO_ANGLE')),
        CONSTRAINT "CHK_vehicle_check_templates_garage_parent"
          CHECK (("kind" = 'ITEM') = ("parent_id" IS NOT NULL)),
        CONSTRAINT "CHK_vehicle_check_templates_garage_result_type"
          CHECK ("kind" <> 'SECTION' OR "result_type" IN ('OK_NG', 'YES_NO', 'CHECK')),
        CONSTRAINT "CHK_vehicle_check_templates_garage_extra_data_object"
          CHECK (jsonb_typeof("extra_data") = 'object')
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "vehicle_receptions_garage" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "reception_no" character varying(30) NOT NULL,
        "case_id" uuid,
        "status" character varying(50) NOT NULL DEFAULT 'DRAFT',
        "body_type" character varying(20) NOT NULL,
        "customer_code" character varying(100),
        "customer_name" character varying(255) NOT NULL,
        "customer_phone" character varying(30),
        "license_plate" character varying(50) NOT NULL,
        "vehicle_brand_name" character varying(255),
        "vehicle_model_name" character varying(255),
        "odometer_km" integer,
        "fuel_level" smallint,
        "customer_request" text,
        "advisor_notes" text,
        "section_notes" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "test_drive_consent" boolean NOT NULL DEFAULT true,
        "received_at" timestamptz,
        "received_by" uuid,
        "delivered_at" timestamptz,
        "delivered_by" uuid,
        "cancelled_reason" text,
        "created_by" uuid,
        "updated_by" uuid,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_vehicle_receptions_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_vehicle_receptions_garage_case" FOREIGN KEY ("case_id")
          REFERENCES "cases_garage" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_vehicle_receptions_garage_status"
          CHECK ("status" IN ('DRAFT', 'RECEIVED', 'DELIVERED', 'CANCELLED')),
        CONSTRAINT "CHK_vehicle_receptions_garage_body_type"
          CHECK ("body_type" IN ('SEDAN_4D', 'HATCHBACK_5D', 'MINIVAN')),
        CONSTRAINT "CHK_vehicle_receptions_garage_fuel_level"
          CHECK ("fuel_level" IS NULL OR "fuel_level" BETWEEN 0 AND 4),
        CONSTRAINT "CHK_vehicle_receptions_garage_odometer"
          CHECK ("odometer_km" IS NULL OR "odometer_km" >= 0),
        CONSTRAINT "CHK_vehicle_receptions_garage_section_notes_object"
          CHECK (jsonb_typeof("section_notes") = 'object'),
        CONSTRAINT "CHK_vehicle_receptions_garage_extra_data_object"
          CHECK (jsonb_typeof("extra_data") = 'object')
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "vehicle_reception_checks_garage" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "reception_id" uuid NOT NULL,
        "stage" character varying(20) NOT NULL,
        "item_id" uuid,
        "section_code" character varying(50) NOT NULL,
        "section_name" character varying(255) NOT NULL,
        "result_type" character varying(20) NOT NULL,
        "item_code" character varying(50) NOT NULL,
        "item_name" character varying(255) NOT NULL,
        "result" character varying(10),
        "note" text,
        "require_photo_when_ng" boolean NOT NULL DEFAULT false,
        "sort_order" smallint NOT NULL DEFAULT 0,
        "updated_by" uuid,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT "PK_vehicle_reception_checks_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_vehicle_reception_checks_garage_reception" FOREIGN KEY ("reception_id")
          REFERENCES "vehicle_receptions_garage" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_vehicle_reception_checks_garage_item" FOREIGN KEY ("item_id")
          REFERENCES "vehicle_check_templates_garage" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_vehicle_reception_checks_garage_stage"
          CHECK ("stage" IN ('RECEPTION', 'DELIVERY')),
        CONSTRAINT "CHK_vehicle_reception_checks_garage_result"
          CHECK ("result" IS NULL OR "result" IN ('OK', 'NG', 'YES', 'NO', 'CHECKED', 'NA')),
        CONSTRAINT "CHK_vehicle_reception_checks_garage_extra_data_object"
          CHECK (jsonb_typeof("extra_data") = 'object')
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "vehicle_reception_photos_garage" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "reception_id" uuid NOT NULL,
        "file_id" uuid NOT NULL,
        "stage" character varying(20) NOT NULL,
        "angle" character varying(50) NOT NULL,
        "angle_name" character varying(255),
        "check_id" uuid,
        "damage_type" character varying(20),
        "note" text,
        "taken_at" timestamptz NOT NULL DEFAULT now(),
        "sort_order" smallint NOT NULL DEFAULT 0,
        "created_by" uuid,
        "deleted_at" timestamptz,
        "deleted_by" uuid,
        "extra_data" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "created_at" timestamptz NOT NULL DEFAULT now(),
        "updated_at" timestamptz NOT NULL DEFAULT now(),
        "is_deleted" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_vehicle_reception_photos_garage_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_vehicle_reception_photos_garage_reception" FOREIGN KEY ("reception_id")
          REFERENCES "vehicle_receptions_garage" ("id") ON DELETE CASCADE,
        CONSTRAINT "FK_vehicle_reception_photos_garage_file" FOREIGN KEY ("file_id")
          REFERENCES "file_attachments" ("id"),
        CONSTRAINT "FK_vehicle_reception_photos_garage_check" FOREIGN KEY ("check_id")
          REFERENCES "vehicle_reception_checks_garage" ("id") ON DELETE SET NULL,
        CONSTRAINT "CHK_vehicle_reception_photos_garage_stage"
          CHECK ("stage" IN ('RECEPTION', 'DELIVERY')),
        CONSTRAINT "CHK_vehicle_reception_photos_garage_damage_type"
          CHECK ("damage_type" IS NULL OR "damage_type" IN ('SCRATCH', 'DENT', 'CRACK', 'PAINT', 'BROKEN', 'OTHER')),
        CONSTRAINT "CHK_vehicle_reception_photos_garage_extra_data_object"
          CHECK (jsonb_typeof("extra_data") = 'object')
      )
    `);

    for (const [name, sql] of INDEXES) {
      await queryRunner.query(`CREATE ${sql.replace('{name}', `"${name}"`)}`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const [name] of [...INDEXES].reverse()) {
      await queryRunner.query(`DROP INDEX IF EXISTS "${name}"`);
    }
    for (const table of TABLES_DROP_ORDER) {
      await queryRunner.query(`DROP TABLE IF EXISTS "${table}"`);
    }
  }
}

const TABLES_DROP_ORDER = [
  'vehicle_reception_photos_garage',
  'vehicle_reception_checks_garage',
  'vehicle_receptions_garage',
  'vehicle_check_templates_garage',
] as const;

/** `[tên index, phần câu lệnh sau CREATE]`; `{name}` được thay bằng tên index. */
const INDEXES: ReadonlyArray<readonly [string, string]> = [
  [
    'UQ_vehicle_check_templates_garage_code',
    `UNIQUE INDEX IF NOT EXISTS {name} ON "vehicle_check_templates_garage"
      ("kind", COALESCE("parent_id", '00000000-0000-0000-0000-000000000000'::uuid), "code")
      WHERE "is_deleted" = false`,
  ],
  [
    'IDX_vehicle_check_templates_garage_parent',
    'INDEX IF NOT EXISTS {name} ON "vehicle_check_templates_garage" ("parent_id")',
  ],
  [
    'IDX_vehicle_check_templates_garage_kind',
    'INDEX IF NOT EXISTS {name} ON "vehicle_check_templates_garage" ("kind")',
  ],
  [
    'IDX_vehicle_check_templates_garage_is_deleted',
    'INDEX IF NOT EXISTS {name} ON "vehicle_check_templates_garage" ("is_deleted")',
  ],
  [
    'UQ_vehicle_receptions_garage_reception_no',
    'UNIQUE INDEX IF NOT EXISTS {name} ON "vehicle_receptions_garage" ("reception_no") WHERE "is_deleted" = false',
  ],
  [
    'IDX_vehicle_receptions_garage_case',
    'INDEX IF NOT EXISTS {name} ON "vehicle_receptions_garage" ("case_id")',
  ],
  [
    'IDX_vehicle_receptions_garage_license_plate',
    'INDEX IF NOT EXISTS {name} ON "vehicle_receptions_garage" ("license_plate")',
  ],
  [
    'IDX_vehicle_receptions_garage_status',
    'INDEX IF NOT EXISTS {name} ON "vehicle_receptions_garage" ("status")',
  ],
  [
    'IDX_vehicle_receptions_garage_received_at',
    'INDEX IF NOT EXISTS {name} ON "vehicle_receptions_garage" ("received_at")',
  ],
  [
    'IDX_vehicle_receptions_garage_is_deleted',
    'INDEX IF NOT EXISTS {name} ON "vehicle_receptions_garage" ("is_deleted")',
  ],
  [
    'UQ_vehicle_reception_checks_garage_item',
    'UNIQUE INDEX IF NOT EXISTS {name} ON "vehicle_reception_checks_garage" ("reception_id", "stage", "item_code")',
  ],
  [
    'IDX_vehicle_reception_checks_garage_item_id',
    'INDEX IF NOT EXISTS {name} ON "vehicle_reception_checks_garage" ("item_id")',
  ],
  [
    'IDX_vehicle_reception_photos_garage_reception',
    'INDEX IF NOT EXISTS {name} ON "vehicle_reception_photos_garage" ("reception_id", "stage")',
  ],
  [
    'IDX_vehicle_reception_photos_garage_file',
    'INDEX IF NOT EXISTS {name} ON "vehicle_reception_photos_garage" ("file_id")',
  ],
  [
    'IDX_vehicle_reception_photos_garage_check',
    'INDEX IF NOT EXISTS {name} ON "vehicle_reception_photos_garage" ("check_id")',
  ],
  [
    'IDX_vehicle_reception_photos_garage_is_deleted',
    'INDEX IF NOT EXISTS {name} ON "vehicle_reception_photos_garage" ("is_deleted")',
  ],
];

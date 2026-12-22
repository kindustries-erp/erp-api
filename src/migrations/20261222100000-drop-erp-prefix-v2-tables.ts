import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * KINDU-5269: bỏ tiền tố `erp_` ở 8 bảng V2 (đặt tên `<gốc>_<hậu tố>` theo module).
 * Chỉ đổi tên bảng, ràng buộc và index; dữ liệu, cột và FK giữ nguyên (FK từ bảng khác
 * trỏ theo OID nên tự theo bảng mới). View `erp_business_partners` (đọc/ghi được) giữ
 * tương thích cho SQL thô của V1; bỏ khi tắt V1. Lưu ý: view chặn ALTER COLUMN TYPE trên
 * `business_partners_management`, migration sau muốn đổi kiểu cột phải bỏ view trước.
 * Ràng buộc/index đổi tên có kiểm tồn tại vì tên ở staging/production có thể lệch demo.
 */

interface TableRename {
  from: string;
  to: string;
  constraints: Array<[string, string]>;
  indexes: Array<[string, string]>;
}

const swap = (name: string, from: string, to: string): [string, string] => [
  name,
  name.replace(from, to),
];

const pairs = (names: string[], from: string, to: string) =>
  names.map((n) => swap(n, from, to));

const BP = 'erp_business_partners';
const BP_NEW = 'business_partners_management';
const ORD = 'erp_proc_orders';
const ORD_NEW = 'proc_orders_erp';
const OL = 'erp_proc_order_lines';
const OL_NEW = 'proc_order_lines_erp';
const ACC = 'erp_proc_order_acceptances';
const ACC_NEW = 'proc_order_acceptances_erp';
const REQ = 'erp_proc_requests';
const REQ_NEW = 'proc_requests_erp';
const RL = 'erp_proc_request_lines';
const RL_NEW = 'proc_request_lines_erp';

export const V2_TABLE_RENAMES: TableRename[] = [
  {
    from: BP,
    to: BP_NEW,
    constraints: [
      [`${BP}_pkey`, `PK_${BP_NEW}`],
      swap(`CHK_${BP}_extra_data_object`, BP, BP_NEW),
    ],
    indexes: pairs([`IDX_${BP}_tax_code`, `UQ_${BP}_code_active`], BP, BP_NEW),
  },
  {
    from: 'erp_approval_events',
    to: 'approval_events_management',
    constraints: [['PK_erp_approval_events', 'PK_approval_events_management']],
    indexes: [
      ['IDX_erp_approval_events_doc', 'IDX_approval_events_management_doc'],
    ],
  },
  {
    from: 'erp_approval_settings',
    to: 'approval_settings_management',
    constraints: [
      ['PK_erp_approval_settings', 'PK_approval_settings_management'],
    ],
    indexes: [],
  },
  {
    from: REQ,
    to: REQ_NEW,
    constraints: pairs(
      [`PK_${REQ}`, `UQ_${REQ}_no`, `CHK_${REQ}_extra_data_object`],
      REQ,
      REQ_NEW,
    ),
    indexes: pairs(
      ['approver_id', 'deleted', 'ordering', 'status'].map(
        (s) => `IDX_${REQ}_${s}`,
      ),
      REQ,
      REQ_NEW,
    ),
  },
  {
    from: RL,
    to: RL_NEW,
    constraints: pairs(
      [
        `PK_${RL}`,
        `FK_${RL}_request`,
        `CHK_${RL}_type`,
        `CHK_${RL}_qty`,
        `CHK_${RL}_extra_data_object`,
      ],
      RL,
      RL_NEW,
    ),
    indexes: pairs([`IDX_${RL}_item`, `IDX_${RL}_request`], RL, RL_NEW),
  },
  {
    from: ORD,
    to: ORD_NEW,
    constraints: pairs(
      [
        `PK_${ORD}`,
        `UQ_${ORD}_no`,
        `FK_${ORD}_request`,
        `CHK_${ORD}_source`,
        `CHK_${ORD}_extra_data_object`,
      ],
      ORD,
      ORD_NEW,
    ),
    indexes: pairs(
      [
        'approver_id',
        'deleted',
        'fulfillment',
        'request',
        'status',
        'supplier',
      ].map((s) => `IDX_${ORD}_${s}`),
      ORD,
      ORD_NEW,
    ),
  },
  {
    from: OL,
    to: OL_NEW,
    constraints: pairs(
      [
        `PK_${OL}`,
        `FK_${OL}_order`,
        `FK_${OL}_request_line`,
        `CHK_${OL}_type`,
        `CHK_${OL}_fulfilled`,
        `CHK_${OL}_extra_data_object`,
      ],
      OL,
      OL_NEW,
    ),
    indexes: pairs(
      [`IDX_${OL}_item`, `IDX_${OL}_order`, `IDX_${OL}_request_line`],
      OL,
      OL_NEW,
    ),
  },
  {
    from: ACC,
    to: ACC_NEW,
    constraints: [
      swap(`PK_${ACC}`, ACC, ACC_NEW),
      ['FK_erp_proc_acc_line', `FK_${ACC_NEW}_line`],
      ['FK_erp_proc_acc_order', `FK_${ACC_NEW}_order`],
      ['CHK_erp_proc_acc_qty', `CHK_${ACC_NEW}_qty`],
      swap(`CHK_${ACC}_extra_data_object`, ACC, ACC_NEW),
    ],
    indexes: [
      ['IDX_erp_proc_acc_line', `IDX_${ACC_NEW}_line`],
      ['IDX_erp_proc_acc_order', `IDX_${ACC_NEW}_order`],
    ],
  },
];

/** Đổi tên ràng buộc nếu có trên bảng (khối DO vì RENAME CONSTRAINT không có IF EXISTS). */
const renameConstraintSql = (table: string, from: string, to: string) =>
  `DO $$ BEGIN
     IF EXISTS (SELECT 1 FROM pg_constraint
                WHERE conname = '${from}' AND conrelid = 'public."${table}"'::regclass) THEN
       ALTER TABLE "${table}" RENAME CONSTRAINT "${from}" TO "${to}";
     END IF;
   END $$`;

const renameIndexSql = (from: string, to: string) =>
  `ALTER INDEX IF EXISTS "${from}" RENAME TO "${to}"`;

/** Dừng nếu còn tên nào ở phía đích (tránh đổi tên đè hoặc chạy hai lần). */
const guardSql = (blocked: string[]) =>
  `DO $$ DECLARE hit text; BEGIN
     SELECT string_agg(n, ', ') INTO hit
       FROM unnest(ARRAY[${blocked.map((n) => `'${n}'`).join(', ')}]) AS n
      WHERE to_regclass('public."' || n || '"') IS NOT NULL;
     IF hit IS NOT NULL THEN
       RAISE EXCEPTION 'Đã tồn tại %, dừng migration', hit;
     END IF;
   END $$`;

export class DropErpPrefixV2Tables20261222100000 implements MigrationInterface {
  name = 'DropErpPrefixV2Tables20261222100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(guardSql(V2_TABLE_RENAMES.map((t) => t.to)));
    for (const t of V2_TABLE_RENAMES) {
      await queryRunner.query(`ALTER TABLE "${t.from}" RENAME TO "${t.to}"`);
    }
    for (const t of V2_TABLE_RENAMES) {
      for (const [from, to] of t.constraints) {
        await queryRunner.query(renameConstraintSql(t.to, from, to));
      }
      for (const [from, to] of t.indexes) {
        await queryRunner.query(renameIndexSql(from, to));
      }
    }
    await queryRunner.query(`CREATE VIEW "${BP}" AS SELECT * FROM "${BP_NEW}"`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP VIEW IF EXISTS "${BP}"`);
    await queryRunner.query(guardSql(V2_TABLE_RENAMES.map((t) => t.from)));
    for (const t of [...V2_TABLE_RENAMES].reverse()) {
      for (const [from, to] of [...t.indexes].reverse()) {
        await queryRunner.query(renameIndexSql(to, from));
      }
      for (const [from, to] of [...t.constraints].reverse()) {
        await queryRunner.query(renameConstraintSql(t.to, to, from));
      }
    }
    for (const t of [...V2_TABLE_RENAMES].reverse()) {
      await queryRunner.query(`ALTER TABLE "${t.to}" RENAME TO "${t.from}"`);
    }
  }
}

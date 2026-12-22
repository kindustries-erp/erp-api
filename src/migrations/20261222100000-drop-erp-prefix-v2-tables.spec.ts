import { QueryRunner } from 'typeorm';

import {
  DropErpPrefixV2Tables20261222100000,
  V2_TABLE_RENAMES,
} from './20261222100000-drop-erp-prefix-v2-tables';

describe('DropErpPrefixV2Tables20261222100000', () => {
  const makeRunner = () => {
    const query = jest.fn().mockResolvedValue(undefined);
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c) => c[0] as string);

  it('đổi đúng 8 bảng sang tên không có tiền tố erp_', () => {
    expect(V2_TABLE_RENAMES.map((t) => [t.from, t.to])).toEqual([
      ['erp_business_partners', 'business_partners_management'],
      ['erp_approval_events', 'approval_events_management'],
      ['erp_approval_settings', 'approval_settings_management'],
      ['erp_proc_requests', 'proc_requests_erp'],
      ['erp_proc_request_lines', 'proc_request_lines_erp'],
      ['erp_proc_orders', 'proc_orders_erp'],
      ['erp_proc_order_lines', 'proc_order_lines_erp'],
      ['erp_proc_order_acceptances', 'proc_order_acceptances_erp'],
    ]);
  });

  it('đủ 28 ràng buộc và 20 index, tên mới không còn erp_ và không trùng', () => {
    const constraints = V2_TABLE_RENAMES.flatMap((t) => t.constraints);
    const indexes = V2_TABLE_RENAMES.flatMap((t) => t.indexes);
    expect(constraints).toHaveLength(28);
    expect(indexes).toHaveLength(20);
    const all = [...constraints, ...indexes];
    for (const [from, to] of all) {
      expect(from).toContain('erp_');
      expect(to).not.toMatch(/(^|_)erp_(proc|approval|business)/);
    }
    const targets = all.map(([, to]) => to);
    expect(new Set(targets).size).toBe(targets.length);
  });

  it('up(): kiểm tên đích, đổi tên bảng trước, view tương thích ở cuối, không động vào dữ liệu', async () => {
    const { runner, query } = makeRunner();
    await new DropErpPrefixV2Tables20261222100000().up(runner);
    const sql = sqlOf(query);
    expect(sql[0]).toContain('RAISE EXCEPTION');
    expect(sql[0]).toContain("'proc_orders_erp'");
    expect(sql[1]).toBe(
      'ALTER TABLE "erp_business_partners" RENAME TO "business_partners_management"',
    );
    expect(sql[8]).toContain('RENAME TO "proc_order_acceptances_erp"');
    expect(sql[sql.length - 1]).toBe(
      'CREATE VIEW "erp_business_partners" AS SELECT * FROM "business_partners_management"',
    );
    const all = sql.join('\n');
    expect(all).toContain(
      'RENAME CONSTRAINT "erp_business_partners_pkey" TO "PK_business_partners_management"',
    );
    expect(all).toContain(
      'ALTER INDEX IF EXISTS "UQ_erp_business_partners_code_active" RENAME TO "UQ_business_partners_management_code_active"',
    );
    expect(all).toContain(
      '"FK_erp_proc_acc_line" TO "FK_proc_order_acceptances_erp_line"',
    );
    expect(all).not.toMatch(/\bDROP\b|\bDELETE\b|\bUPDATE\b|ALTER COLUMN/i);
  });

  it('ràng buộc đổi tên trong khối DO có kiểm tồn tại trên bảng mới', async () => {
    const { runner, query } = makeRunner();
    await new DropErpPrefixV2Tables20261222100000().up(runner);
    const fk = sqlOf(query).find((s) =>
      s.includes('"FK_erp_proc_orders_request"'),
    );
    expect(fk).toContain("conname = 'FK_erp_proc_orders_request'");
    expect(fk).toContain(`'public."proc_orders_erp"'::regclass`);
    expect(fk).toContain('ALTER TABLE "proc_orders_erp" RENAME CONSTRAINT');
  });

  it('down(): bỏ view trước, kiểm tên cũ, hoàn tác tên, đổi tên bảng ở cuối', async () => {
    const { runner, query } = makeRunner();
    await new DropErpPrefixV2Tables20261222100000().down(runner);
    const sql = sqlOf(query);
    expect(sql[0]).toBe('DROP VIEW IF EXISTS "erp_business_partners"');
    expect(sql[1]).toContain("'erp_business_partners'");
    const all = sql.join('\n');
    expect(all).toContain(
      'RENAME CONSTRAINT "PK_business_partners_management" TO "erp_business_partners_pkey"',
    );
    expect(all).toContain(
      'ALTER INDEX IF EXISTS "IDX_proc_orders_erp_status" RENAME TO "IDX_erp_proc_orders_status"',
    );
    expect(sql[sql.length - 1]).toBe(
      'ALTER TABLE "business_partners_management" RENAME TO "erp_business_partners"',
    );
    expect(
      sql.slice(-8).every((s) => /^ALTER TABLE "\w+" RENAME TO "erp_/.test(s)),
    ).toBe(true);
  });

  it('up() rồi down() dùng cùng số lệnh', async () => {
    const a = makeRunner();
    const b = makeRunner();
    const m = new DropErpPrefixV2Tables20261222100000();
    await m.up(a.runner);
    await m.down(b.runner);
    expect(a.query).toHaveBeenCalledTimes(58);
    expect(b.query).toHaveBeenCalledTimes(58);
  });
});

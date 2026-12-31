import {
  createSqlCapture,
  SqlCapture,
} from '@/common/testing/sql-capture.testing';
import appDataSource from '@/db/data-source';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseColumnOptionsService } from './case-column-options.service';
import { CaseListQueryService } from './case-list-query.service';

describe('CaseColumnOptionsService', () => {
  let cap: SqlCapture;
  let service: CaseColumnOptionsService;

  beforeEach(async () => {
    cap = await createSqlCapture(appDataSource.options.entities as never[]);
    const list = new CaseListQueryService(
      cap.dataSource.getRepository(CaseGarage),
      {} as never,
    );
    service = new CaseColumnOptionsService(list);
  });

  it('cột ngoài whitelist trả trang rỗng, không chạy truy vấn', async () => {
    const res = await service.findOptions('b1', 'raw_data; drop', {});
    expect(res.items).toEqual([]);
    expect(res.pagination.total).toBe(0);
    expect(cap.calls).toHaveLength(0);
  });

  it('cột EN hợp lệ: DISTINCT trong chi nhánh, bỏ vụ việc đã xóa, từ khóa thành tham số', async () => {
    cap.respond((sql) =>
      sql.includes('COUNT(DISTINCT')
        ? [{ total: '2' }]
        : [{ value: '51A-1' }, { value: '51A-2' }],
    );
    const res = await service.findOptions('b1', 'licensePlate', {
      search: "51' --",
      pageSize: 999,
    });
    expect(res.items).toEqual([
      { label: '51A-1', value: '51A-1' },
      { label: '51A-2', value: '51A-2' },
    ]);
    expect(res.pagination).toMatchObject({ pageSize: 200, total: 2 });
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain('"c"."branch_id" = $1');
      expect(sql).toContain('"c"."external_deleted_at" IS NULL');
      expect(sql).not.toContain("51' --");
      expect(params[0]).toBe('b1');
    }
  });

  it('caseSource=KGARA_OJ: gợi ý chỉ lấy từ phiếu đồng bộ TK2', async () => {
    cap.respond((sql) =>
      sql.includes('COUNT(DISTINCT') ? [{ total: '0' }] : [],
    );
    await service.findOptions('b1', 'licensePlate', {
      caseSource: 'KGARA_OJ' as never,
    });
    expect(cap.calls.length).toBeGreaterThan(0);
    for (const { sql } of cap.calls) {
      expect(sql).toContain('"c"."account_key" =');
      expect(sql).not.toContain('NOT ("c"."origin"');
    }
  });

  it('invoiceNumbers: trả danh sách số hóa đơn distinct trong phạm vi đã lọc', async () => {
    cap.respond((sql) =>
      sql.includes('COUNT(*)')
        ? [{ total: '2' }]
        : [{ value: '00001' }, { value: '00002' }],
    );
    const res = await service.findOptions('b1', 'invoiceNumbers', {
      search: '000',
    });
    expect(res.items).toEqual([
      { label: '00001', value: '00001' },
      { label: '00002', value: '00002' },
    ]);
    expect(res.pagination.total).toBe(2);
    expect(cap.calls[0].sql).toContain('case_invoice_links_garage');
    expect(cap.calls[0].sql).toContain('finance_invoices');
  });

  it.each(['licensePlate', 'statusName', 'invoiceNumbers'])(
    'tableSearch: gợi ý cột %s chỉ lấy từ phiếu khớp từ khóa của bảng',
    async (column) => {
      cap.respond((sql) => (sql.includes('COUNT(') ? [{ total: '0' }] : []));
      await service.findOptions('b1', column, { tableSearch: " 30A' " });
      expect(cap.calls.length).toBeGreaterThan(0);
      for (const { sql, params } of cap.calls) {
        expect(sql).toContain('"c"."license_plate" ILIKE');
        expect(sql).not.toContain("30A'");
        expect(params).toContain("%30A'%");
      }
    },
  );

  it('không có tableSearch thì không thêm điều kiện từ khóa', async () => {
    cap.respond((sql) => (sql.includes('COUNT(') ? [{ total: '0' }] : []));
    await service.findOptions('b1', 'statusName', { tableSearch: '  ' });
    for (const { sql } of cap.calls) {
      expect(sql).not.toContain('"c"."license_plate" ILIKE');
    }
  });
});

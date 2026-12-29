import {
  createSqlCapture,
  SqlCapture,
} from '@/common/testing/sql-capture.testing';
import { GARAGE_DEBT_BASELINE_DATE } from '../helpers/garage-debt-sql.helper';
import { CustomerDebtQueryService } from './customer-debt-query.service';
import { SupplierDebtQueryService } from './supplier-debt-query.service';

describe.each([
  ['CustomerDebtQueryService', CustomerDebtQueryService, 'RECEIVABLE'],
  ['SupplierDebtQueryService', SupplierDebtQueryService, 'PAYABLE'],
] as const)('%s (gộp theo groupBy)', (_name, Service, direction) => {
  let cap: SqlCapture;
  let service: CustomerDebtQueryService | SupplierDebtQueryService;

  beforeEach(async () => {
    cap = await createSqlCapture();
    service = new Service(cap.dataSource);
  });

  it('đọc sổ nợ đúng chiều, nối cases_garage (không kgara_*), lọc chi nhánh, bỏ VOID/excluded/đã xóa, kẹp mốc', async () => {
    await service.findPage({ branchId: 'b1', from: '2020-01-01' });

    expect(cap.calls.length).toBeGreaterThan(0);
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain('FROM "debts_garage" "d"');
      expect(sql).toContain(
        'LEFT JOIN "cases_garage" "cg" ON cg.id = d.case_id',
      );
      expect(sql).not.toContain('kgara_');
      expect(sql).toContain('d.is_deleted = false');
      expect(sql).toContain("d.status <> 'VOID'");
      expect(sql).toContain('d.excluded = false');
      expect(params).toEqual(
        expect.arrayContaining([direction, 'b1', GARAGE_DEBT_BASELINE_DATE]),
      );
      expect(params).not.toContain('2020-01-01');
    }
  });

  it('mặc định gộp theo xe (biển số chuẩn hóa, không biển số thì đứng riêng theo phiếu)', async () => {
    await service.findPage({ branchId: 'b1' });
    const sql = cap.calls[0].sql;
    expect(sql).toContain(
      "GROUP BY COALESCE(NULLIF(UPPER(TRIM(d.license_plate)), ''), 'case:'",
    );
    expect(sql).toContain('\'vehicle\' AS "group_by"');
  });

  it.each([
    ['customer', "COALESCE(cg.account_key, '') || '|' ||"],
    ['party', "d.party_type || '|' ||"],
  ] as const)('groupBy=%s đổi khóa nhóm', async (groupBy, keySql) => {
    await service.findPage({ branchId: 'b1', groupBy });
    expect(cap.calls[0].sql).toContain(`GROUP BY ${keySql}`);
    expect(cap.calls[0].sql).toContain(`'${groupBy}' AS "group_by"`);
  });

  it('groupBy lạ bị từ chối, không ghép vào SQL', async () => {
    await expect(
      service.findPage({ groupBy: "x'; DROP" as never }),
    ).rejects.toThrow('Cách gộp công nợ không hợp lệ.');
    expect(cap.calls).toHaveLength(0);
  });

  it('groupBy=month: phải thu gộp theo tháng ngày tính nợ, tháng cũ trước; phải trả bị từ chối', async () => {
    if (direction === 'PAYABLE') {
      await expect(service.findPage({ groupBy: 'month' })).rejects.toThrow(
        'Cách gộp công nợ không hợp lệ.',
      );
      expect(cap.calls).toHaveLength(0);
      return;
    }
    await service.findPage({ groupBy: 'month', scope: 'outstanding' });
    expect(cap.calls[0].sql).toContain(
      "GROUP BY TO_CHAR(d.due_base_date, 'YYYY-MM')",
    );
    const last = cap.calls[cap.calls.length - 1].sql;
    expect(last).toMatch(/ORDER BY g\.group_key ASC/);

    cap.calls.length = 0;
    await service.findPage({ groupBy: 'month', sort: '-balanceAmount' });
    expect(cap.calls[cap.calls.length - 1].sql).toMatch(
      /ORDER BY g\.balance_amount DESC/,
    );
  });

  it('from sau mốc thì dùng from; to cắt về ngày', async () => {
    await service.findPage({
      branchId: 'b1',
      from: '2026-09-01',
      to: '2026-09-30 10:00:00',
    });
    expect(cap.calls[0].params).toEqual(
      expect.arrayContaining(['2026-09-01', '2026-09-30']),
    );
  });

  it('scope outstanding chỉ lấy nhóm còn nợ; scope all thì không lọc số dư', async () => {
    await service.findPage({ branchId: 'b1', scope: 'outstanding' });
    expect(cap.calls[0].sql).toContain('g.balance_amount > 0');

    cap.calls.length = 0;
    await service.findPage({ branchId: 'b1', scope: 'all' });
    expect(cap.calls[0].sql).not.toContain('g.balance_amount > 0');
  });

  it('ánh xạ dòng, phân trang, sắp mặc định theo còn nợ và phá hòa bằng group_key', async () => {
    cap.respond((sql) =>
      sql.includes('COUNT(*)')
        ? [{ total: '31' }]
        : [
            {
              group_by: 'vehicle',
              group_key: '51A-1',
              group_label: '51A-1',
              license_plates: ['51A-1'],
              chassis_numbers: 'RLNVF1234',
              vehicle_brand_names: 'VinFast',
              vehicle_model_names: 'VF8',
              customer_names: 'An',
              customer_codes: 'KH001',
              party_names: 'An, Bảo Việt',
              balance_amount: '200.00',
              customer_balance: '50',
              insurer_balance: '150',
              case_count: 2,
            },
          ],
    );

    const res = await service.findPage({
      branchId: 'b1',
      page: 2,
      pageSize: 10,
    });

    expect(res.items[0]).toMatchObject({
      groupBy: 'vehicle',
      groupKey: '51A-1',
      licensePlates: ['51A-1'],
      chassisNumbers: 'RLNVF1234',
      vehicleBrandNames: 'VinFast',
      vehicleModelNames: 'VF8',
      customerNames: 'An',
      customerCodes: 'KH001',
      balanceAmount: 200,
      customerBalance: 50,
      insurerBalance: 150,
      supplierBalance: 0,
    });
    expect(res.pagination).toMatchObject({ page: 2, pageSize: 10, total: 31 });
    const last = cap.calls[cap.calls.length - 1].sql;
    expect(last).toMatch(/ORDER BY g\.balance_amount DESC/);
    expect(last).toContain('g.group_key');
    expect(last).toMatch(/LIMIT 10 OFFSET 10$/);
  });

  it('column-options: cột lạ trả rỗng không truy vấn; cột hợp lệ vẫn trong chi nhánh', async () => {
    const empty = await service.findColumnOptions(
      'raw_data',
      {},
      { branchId: 'b1' },
    );
    expect(empty.items).toEqual([]);
    expect(cap.calls).toHaveLength(0);

    await service.findColumnOptions('licensePlates', {}, { branchId: 'b1' });
    expect(cap.calls.length).toBeGreaterThan(0);
    for (const { params } of cap.calls) expect(params).toContain('b1');
  });

  it('column-options cột Khách hàng dùng g.customer_filter (Tên (Mã)) ở cả customerNames và groupLabel khi groupBy=customer', async () => {
    cap.calls.length = 0;
    await service.findColumnOptions(
      'customerNames',
      { search: 'KH001' },
      { branchId: 'b1', groupBy: 'vehicle' },
    );
    expect(cap.calls.some((c) => c.sql.includes('g.customer_filter'))).toBe(
      true,
    );

    cap.calls.length = 0;
    await service.findColumnOptions(
      'groupLabel',
      { search: 'KH001' },
      { branchId: 'b1', groupBy: 'customer' },
    );
    expect(cap.calls.some((c) => c.sql.includes('g.customer_filter'))).toBe(
      true,
    );
  });

  it('column-options cột Xe và Hãng/Dòng xe dùng g.vehicle_filter và g.vehicle_info_filter', async () => {
    cap.calls.length = 0;
    await service.findColumnOptions(
      'groupLabel',
      { search: 'RLN' },
      { branchId: 'b1', groupBy: 'vehicle' },
    );
    expect(cap.calls.some((c) => c.sql.includes('g.vehicle_filter'))).toBe(
      true,
    );

    cap.calls.length = 0;
    await service.findColumnOptions(
      'vehicleInfo',
      { search: 'VF8' },
      { branchId: 'b1', groupBy: 'vehicle' },
    );
    expect(cap.calls.some((c) => c.sql.includes('g.vehicle_info_filter'))).toBe(
      true,
    );
  });
});

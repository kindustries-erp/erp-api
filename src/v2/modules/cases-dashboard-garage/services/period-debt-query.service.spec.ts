import { PeriodDebtQueryService, vnToday } from './period-debt-query.service';

/** Query builder giả: ghi lại mọi lệnh gọi, `getRawMany` trả kết quả theo thứ tự đã nạp. */
function fakeBuilder(result: unknown[]) {
  const calls: Array<[string, unknown[]]> = [];
  const qb: Record<string, unknown> = {};
  const chain = (name: string) =>
    jest.fn((...args: unknown[]) => {
      calls.push([name, args]);
      if (name === 'from' && typeof args[0] === 'function') {
        (args[0] as (s: unknown) => unknown)(qb);
      }
      return qb;
    });
  for (const name of [
    'from',
    'select',
    'addSelect',
    'where',
    'andWhere',
    'leftJoin',
    'orderBy',
    'addOrderBy',
    'groupBy',
  ]) {
    qb[name] = chain(name);
  }
  qb.getRawMany = jest.fn().mockResolvedValue(result);
  const sql = () =>
    calls
      .filter(([n]) => n === 'where' || n === 'andWhere')
      .map(([, a]) => a[0])
      .join(' | ');
  const params = () =>
    Object.assign(
      {},
      ...calls
        .filter(([n]) => n === 'where' || n === 'andWhere')
        .map(([, a]) => (a[1] as object) ?? {}),
    ) as Record<string, unknown>;
  return { qb, calls, sql, params };
}

function setup(results: unknown[][], query: jest.Mock = jest.fn()) {
  const builders = results.map(fakeBuilder);
  let i = 0;
  const dataSource = {
    createQueryBuilder: jest.fn(() => builders[i++].qb),
    manager: { query },
  };
  return {
    service: new PeriodDebtQueryService(dataSource as never),
    builders,
    query,
  };
}

describe('PeriodDebtQueryService', () => {
  it('vnToday: ngày theo giờ VN', () => {
    expect(vnToday(new Date('2026-11-30T18:00:00Z'))).toBe('2026-12-01');
    expect(vnToday(new Date('2026-11-30T16:59:00Z'))).toBe('2026-11-30');
  });

  it('phải thu theo biển số: kẹp mốc theo dõi, lọc chi nhánh, đổi tên cột như V1', async () => {
    const t = setup([
      [
        {
          bien_so_xe: '51A-1',
          khach_hang_code: 'KH1',
          khach_hang_name: 'A',
          so_phieu: 2,
          tong_doanh_thu: '300',
          da_thanh_toan: '100',
          con_phai_thu: '200',
          ngay_gan_nhat: new Date(2026, 10, 5),
          ngay_xa_nhat: '2026-10-01',
          max_aging_days: 61,
          aging_0_30: '0',
          aging_31_60: '50',
          aging_61_90: '150',
          aging_over_90: '0',
        },
      ],
    ]);
    const rows = await t.service.customerRows({
      branchId: 'b1',
      from: '2026-01-01',
      to: '2026-11-30',
    });
    expect(t.builders[0].params()).toMatchObject({
      ledgerFrom: '2026-07-01',
      ledgerTo: '2026-11-30',
      ledgerBranch: 'b1',
      ledgerDir: 'RECEIVABLE',
    });
    expect(rows).toEqual([
      {
        licensePlate: '51A-1',
        partnerCode: 'KH1',
        partnerName: 'A',
        caseCount: 2,
        totalAmount: 300,
        paidAmount: 100,
        balanceAmount: 200,
        aging0_30: 0,
        aging31_60: 50,
        aging61_90: 150,
        agingOver90: 0,
        maxAgingDays: 61,
        latestDate: '2026-11-05',
        oldestDate: '2026-10-01',
      },
    ]);
  });

  it('nợ còn mở: từ mốc theo dõi, chỉ dòng còn nợ, phải trả lấy chi phí làm tổng', async () => {
    const t = setup([
      [],
      [
        {
          license_plate: '51A-2',
          customer_name: 'B',
          cost_amount: '900',
          balance_amount: '400',
        },
      ],
    ]);
    const open = await t.service.loadOpen('b1');
    expect(t.builders[0].sql()).toContain('g.con_phai_thu > 0');
    expect(t.builders[1].sql()).toContain('g.balance_amount > 0');
    expect(t.builders[1].params()).toMatchObject({
      ledgerFrom: '2026-07-01',
      ledgerDir: 'PAYABLE',
    });
    expect(open.supplierRows[0]).toMatchObject({
      licensePlate: '51A-2',
      partnerName: 'B',
      totalAmount: 900,
      balanceAmount: 400,
    });
  });

  it('nhóm phải thu: dòng sổ nợ trong kỳ, cổng V1, chi phí phải trả theo phiếu', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce([{ case_id: 'c1', vat_total: '0' }])
      .mockResolvedValueOnce([]);
    const t = setup(
      [
        [
          {
            case_id: 'c1',
            party_type: 'CUSTOMER',
            license_plate: '51A-1',
            case_code: 'GR-1',
            customer_code: 'KH1',
            customer_name: 'Trần B',
            original_amount: '1000',
            settled_amount: '400',
            balance_amount: '600',
            due_date: '2026-11-01',
          },
        ],
        [{ case_id: 'c1', cost: '700' }],
      ],
      query,
    );
    const sections = await t.service.customerGroups(
      { branchId: 'b1', from: '2026-11-01', to: '2026-11-30T23:59:59' },
      '2026-12-01',
    );
    const recv = t.builders[0];
    expect(recv.sql()).toContain("d.party_type IN ('CUSTOMER', 'INSURER')");
    expect(recv.sql()).toContain("d.status <> 'VOID'");
    expect(recv.params()).toMatchObject({
      dir: 'RECEIVABLE',
      from: '2026-11-01',
      to: '2026-11-30',
      periodBranch: 'b1',
    });
    expect(t.builders[1].params()).toMatchObject({
      dir: 'PAYABLE',
      caseIds: ['c1'],
    });
    expect(query.mock.calls[0][1]).toEqual([['c1']]);
    const individual = sections.find((s) => s.key === 'individual');
    expect(individual?.cases[0]).toMatchObject({
      soChungTu: 'GR-1',
      totalAmount: 1000,
      balanceAmount: 600,
      costAmount: 700,
      aging0_30: 600,
    });
  });

  it('kỳ không có phải thu thì không gọi cổng V1 và không đọc phải trả', async () => {
    const query = jest.fn();
    const t = setup([[]], query);
    const sections = await t.service.customerGroups({ from: '2026-11-01' });
    expect(query).not.toHaveBeenCalled();
    expect(sections.every((s) => s.caseCount === 0)).toBe(true);
  });
});

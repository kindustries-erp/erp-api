import { LegacyCaseReader } from './legacy-case.reader';

const reader = (repo: Record<string, jest.Mock>) =>
  new LegacyCaseReader(repo as never);

/** `settlementSums` chạy hai truy vấn: hoa hồng đã trả và các dòng cấn trừ. */
const sumsQuery = (rows: unknown[], extras: unknown[] = []) =>
  jest.fn((sql: string) =>
    Promise.resolve(sql.includes('"commissionPaid"') ? extras : rows),
  );

describe('LegacyCaseReader', () => {
  it('settlementDetails: lọc theo vụ việc bằng tham số, số tiền là number', async () => {
    const query = jest
      .fn()
      .mockImplementation((sql: string) =>
        Promise.resolve(
          !sql.includes('debt_allocations_garage')
            ? [{ id: 's1', amount: '100.50', bankName: null }]
            : [],
        ),
      );
    const rows = await reader({ query }).settlementDetails('c1');
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('FROM cashflow_vouchers_garage v');
    expect(sql).toContain("cg.origin <> 'NATIVE'");
    expect(sql).not.toMatch(/kgara_case_settlements|erp_bank|erp_cash/);
    expect(sql).toContain('s.case_id = $1');
    expect(sql).toContain('s.trans_date::text');
    expect(sql).toContain('ORDER BY s.created_at DESC, s.id');
    expect(params).toEqual(['c1']);
    expect(rows).toEqual([{ id: 's1', amount: 100.5, bankName: null }]);
  });

  it('settlementDetails: phiếu NATIVE lấy phân bổ còn hiệu lực trên sổ nợ V2, BH theo đối tượng nợ', async () => {
    const query = jest
      .fn()
      .mockImplementation((sql: string) =>
        Promise.resolve(
          sql.includes('debt_allocations_garage')
            ? [{ id: 'a1', amount: '2000000.00', payerType: 'KH' }]
            : [],
        ),
      );
    const rows = await reader({ query }).settlementDetails('c1');
    const nativeSql = query.mock.calls[1][0] as string;
    expect(nativeSql).toContain("cg.origin = 'NATIVE'");
    expect(nativeSql).toContain('a.reversal_of_id IS NULL');
    expect(nativeSql).toContain('a.reversed_at IS NULL');
    expect(nativeSql).toContain("d.party_type = 'INSURER' THEN 'BH'");
    expect(query.mock.calls[1][1]).toEqual(['c1']);
    expect(rows).toEqual([{ id: 'a1', amount: 2_000_000, payerType: 'KH' }]);
  });

  it('settlementSums: sổ nợ đọc cho mọi phiếu, chỉ phiếu NATIVE lấy đã thu từ đó', async () => {
    const query = jest.fn().mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes("cg.origin = 'NATIVE'")
          ? [
              {
                caseId: 'n1',
                native: true,
                original: '5400000.00',
                settled: '3500000.00',
                insurerOriginal: '2160000.00',
                insurerSettled: '0',
                insurerOverCollected: '0',
                overCollected: '260000.00',
                customerOutstanding: '0',
                insurerOutstanding: '2160000.00',
              },
              { caseId: 'g1', native: false, settled: '900.00' },
            ]
          : [],
      ),
    );
    const sums = await reader({ query }).settlementSums(['n1', 'g1', 'k1']);
    expect(sums.get('n1')).toMatchObject({
      receipts: 3_500_000,
      insurerReceipts: 0,
      payments: 0,
      ledger: {
        original: 5_400_000,
        settled: 3_500_000,
        overCollected: 260_000,
        customerOutstanding: 0,
        insurerOutstanding: 2_160_000,
        insurerOriginal: 2_160_000,
        insurerSettled: 0,
        insurerOverCollected: 0,
      },
    });
    expect(sums.get('g1')).toMatchObject({
      receipts: 0,
      ledger: { settled: 900 },
    });
    expect(sums.has('k1')).toBe(false);
  });

  it('settlementSums: đọc phiếu thu chi V2, rỗng thì không truy vấn', async () => {
    const query = sumsQuery([]);
    expect((await reader({ query }).settlementSums([])).size).toBe(0);
    expect(query).not.toHaveBeenCalled();
    await reader({ query }).settlementSums(['c1']);
    const sqls = query.mock.calls.map((c) => c[0]);
    expect(sqls[1]).toContain('cashflow_voucher_case_splits_garage');
    expect(sqls.join()).not.toContain('kgara_case_settlements');
    expect(sqls.join()).not.toContain('kgara_cashflow_vouchers');
  });

  it('settlementSums: gộp hoa hồng đã trả, kể cả vụ việc không có dòng cấn trừ', async () => {
    const query = sumsQuery(
      [{ caseId: 'c1', settlementType: 'PAYMENT', amount: '400' }],
      [
        { caseId: 'c1', commissionPaid: '100.00', supplierExcess: '25' },
        { caseId: 'c2', commissionPaid: '30', supplierExcess: '0' },
      ],
    );
    const sums = await reader({ query }).settlementSums(['c1', 'c2', 'c3']);
    expect((query.mock.calls[0] as unknown[])[1]).toEqual([['c1', 'c2', 'c3']]);
    expect(sums.get('c1')).toMatchObject({
      payments: 400,
      commissionPaid: 100,
      supplierExcess: 25,
    });
    expect(sums.get('c2')).toMatchObject({ payments: 0, commissionPaid: 30 });
    expect(sums.has('c3')).toBe(false);
  });

  it('linkedInvoices: lọc theo vụ việc bằng tham số, giữ null khi mất hóa đơn', async () => {
    const query = jest.fn().mockResolvedValue([
      {
        id: 'l1',
        totalAmount: '1000.00',
        preVatAmount: null,
        vatAmount: '0',
        bankSettledAmount: '250.5',
      },
    ]);
    const links = { query };
    const rows = await new LegacyCaseReader(links as never).linkedInvoices(
      'c1',
    );
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('WHERE l.case_id = $1');
    expect(sql).toContain('i.invoice_date::text');
    expect(sql).toContain('ORDER BY l.created_at DESC, l.id');
    expect(params).toEqual(['c1']);
    expect(rows[0]).toMatchObject({
      totalAmount: 1000,
      preVatAmount: null,
      vatAmount: 0,
      bankSettledAmount: 250.5,
    });
  });

  it('journalItems: chọn dòng lãi gộp như projector, không có thì null', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const target = new LegacyCaseReader({ query } as never);
    await expect(target.journalItems('c1')).resolves.toBeNull();
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('p.hd_phieu_dich_vu_id = k.hd_phieu_dich_vu_id');
    expect(sql).toContain('p.branch_external_id = k.branch_external_id');
    expect(sql).toContain('ORDER BY p.updated_at DESC LIMIT 1');
    expect(params).toEqual(['c1']);
  });
});

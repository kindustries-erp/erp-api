import { LegacyCaseReader } from './legacy-case.reader';

const reader = (repo: Record<string, jest.Mock>) =>
  new LegacyCaseReader(repo as never, {} as never);

describe('LegacyCaseReader', () => {
  it('settlementDetails: lọc theo vụ việc bằng tham số, số tiền là number', async () => {
    const query = jest
      .fn()
      .mockImplementation((sql: string) =>
        Promise.resolve(
          sql.includes('kgara_case_settlements')
            ? [{ id: 's1', amount: '100.50', bankName: null }]
            : [],
        ),
      );
    const rows = await reader({ query }).settlementDetails('c1');
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('FROM kgara_case_settlements s');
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

  it('settlementSums: phiếu NATIVE lấy đã thu từ sổ nợ V2', async () => {
    const find = jest.fn().mockResolvedValue([]);
    const query = jest
      .fn()
      .mockImplementation((sql: string) =>
        Promise.resolve(
          sql.includes('debts_garage')
            ? [{ caseId: 'n1', receipts: '2000000.00' }]
            : [],
        ),
      );
    const sums = await reader({ find, query }).settlementSums(['n1', 'k1']);
    expect(sums.get('n1')).toMatchObject({ receipts: 2_000_000, payments: 0 });
    expect(sums.has('k1')).toBe(false);
  });

  it('settlementSums: chỉ đọc cột cần cho tổng và cảnh báo, rỗng thì không truy vấn', async () => {
    const find = jest.fn().mockResolvedValue([]);
    const query = jest.fn().mockResolvedValue([]);
    expect((await reader({ find, query }).settlementSums([])).size).toBe(0);
    expect(find).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
    await reader({ find, query }).settlementSums(['c1']);
    expect(Object.keys(find.mock.calls[0][0].select)).toEqual(
      expect.arrayContaining(['sourceChannel', 'bankTransactionId', 'amount']),
    );
  });

  it('settlementSums: gộp hoa hồng đã trả, kể cả vụ việc không có dòng cấn trừ', async () => {
    const find = jest
      .fn()
      .mockResolvedValue([
        { caseId: 'c1', settlementType: 'PAYMENT', amount: '400' },
      ]);
    const query = jest.fn().mockResolvedValue([
      { caseId: 'c1', commissionPaid: '100.00', supplierExcess: '25' },
      { caseId: 'c2', commissionPaid: '30', supplierExcess: '0' },
    ]);
    const sums = await reader({ find, query }).settlementSums([
      'c1',
      'c2',
      'c3',
    ]);
    expect(query.mock.calls[0][1]).toEqual([['c1', 'c2', 'c3']]);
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
    const rows = await new LegacyCaseReader(
      {} as never,
      links as never,
    ).linkedInvoices('c1');
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('WHERE l."caseDbId" = $1');
    expect(sql).toContain('i.invoice_date::text');
    expect(sql).toContain('ORDER BY l."createdAt" DESC, l.id');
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
    const target = new LegacyCaseReader({} as never, { query } as never);
    await expect(target.journalItems('c1')).resolves.toBeNull();
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('p.hd_phieu_dich_vu_id = k.hd_phieu_dich_vu_id');
    expect(sql).toContain('p.branch_external_id = k.branch_external_id');
    expect(sql).toContain('ORDER BY p.updated_at DESC LIMIT 1');
    expect(params).toEqual(['c1']);
  });
});

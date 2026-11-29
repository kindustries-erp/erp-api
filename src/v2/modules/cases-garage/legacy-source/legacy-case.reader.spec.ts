import { LegacyCaseReader } from './legacy-case.reader';

const reader = (repo: Record<string, jest.Mock>) =>
  new LegacyCaseReader(repo as never, {} as never);

describe('LegacyCaseReader', () => {
  it('settlementDetails: lọc theo vụ việc bằng tham số, số tiền là number', async () => {
    const query = jest
      .fn()
      .mockResolvedValue([{ id: 's1', amount: '100.50', bankName: null }]);
    const rows = await reader({ query }).settlementDetails('c1');
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('FROM kgara_case_settlements s');
    expect(sql).toContain('s.case_id = $1');
    expect(sql).toContain('s.trans_date::text');
    expect(sql).toContain('ORDER BY s.created_at DESC, s.id');
    expect(params).toEqual(['c1']);
    expect(rows).toEqual([{ id: 's1', amount: 100.5, bankName: null }]);
  });

  it('settlementSums: chỉ đọc cột cần cho tổng và cảnh báo, rỗng thì không truy vấn', async () => {
    const find = jest.fn().mockResolvedValue([]);
    expect((await reader({ find }).settlementSums([])).size).toBe(0);
    expect(find).not.toHaveBeenCalled();
    await reader({ find }).settlementSums(['c1']);
    expect(Object.keys(find.mock.calls[0][0].select)).toEqual(
      expect.arrayContaining(['sourceChannel', 'bankTransactionId', 'amount']),
    );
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

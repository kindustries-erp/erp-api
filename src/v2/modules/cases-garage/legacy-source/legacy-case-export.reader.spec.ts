import { LegacyCaseExportReader } from './legacy-case-export.reader';

describe('LegacyCaseExportReader', () => {
  const ledger = {
    loadCaseLedger: jest
      .fn()
      .mockResolvedValue({ a: { expectedIn: 10, plannedOut: 20 } }),
  };
  const dataSource = {
    query: jest.fn((sql: string) =>
      Promise.resolve(
        sql.includes('string_agg')
          ? [{ id: 'a', invoiceNos: '001, 002' }]
          : [
              {
                id: 'a',
                sourceNote: 'ghi chú',
                dataAsOf: null,
                journalItems: [],
                commissionSource: { TienHoaHongMoiGioi: 30 },
              },
            ],
      ),
    ),
  };
  const reader = new LegacyCaseExportReader(
    dataSource as never,
    { get: () => ledger } as never,
  );

  it('gộp ghi chú, bút toán, số hóa đơn, dự thu và dự chi theo vụ việc', async () => {
    const out = await reader.read(['a', 'b']);
    expect(out.get('a')).toEqual({
      commissionSource: { TienHoaHongMoiGioi: 30 },
      journalItems: [],
      sourceNote: 'ghi chú',
      dataAsOf: null,
      invoiceNos: '001, 002',
      expectedIn: 10,
      plannedOut: 20,
    });
    // Vụ việc không có dòng V1 (nhập tay) vẫn có bản ghi rỗng.
    expect(out.get('b')).toMatchObject({
      commissionSource: null,
      journalItems: null,
      invoiceNos: null,
      expectedIn: 0,
    });
    for (const call of dataSource.query.mock.calls as unknown[][]) {
      expect(call[1]).toEqual([['a', 'b']]);
    }
  });

  it('chỉ lấy khóa hoa hồng của payload KGara, không lấy cả payload', async () => {
    await reader.read(['a']);
    const sql = String((dataSource.query.mock.calls as unknown[][])[0][0]);
    expect(sql).toContain(
      "jsonb_build_object('TienHoaHongMoiGioi', k.raw_data -> 'TienHoaHongMoiGioi', 'TienHoaHongBaoHiem', k.raw_data -> 'TienHoaHongBaoHiem')",
    );
  });

  it('không có id thì không truy vấn', async () => {
    dataSource.query.mockClear();
    ledger.loadCaseLedger.mockClear();
    await expect(reader.read([])).resolves.toEqual(new Map());
    expect(dataSource.query).not.toHaveBeenCalled();
    expect(ledger.loadCaseLedger).not.toHaveBeenCalled();
  });
});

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
      journalItems: [],
      sourceNote: 'ghi chú',
      dataAsOf: null,
      invoiceNos: '001, 002',
      expectedIn: 10,
      plannedOut: 20,
    });
    // Vụ việc không có dòng V1 (nhập tay) vẫn có bản ghi rỗng.
    expect(out.get('b')).toMatchObject({
      journalItems: null,
      invoiceNos: null,
      expectedIn: 0,
    });
    for (const call of dataSource.query.mock.calls as unknown[][]) {
      expect(call[1]).toEqual([['a', 'b']]);
    }
  });

  it('không có id thì không truy vấn', async () => {
    dataSource.query.mockClear();
    ledger.loadCaseLedger.mockClear();
    await expect(reader.read([])).resolves.toEqual(new Map());
    expect(dataSource.query).not.toHaveBeenCalled();
    expect(ledger.loadCaseLedger).not.toHaveBeenCalled();
  });
});

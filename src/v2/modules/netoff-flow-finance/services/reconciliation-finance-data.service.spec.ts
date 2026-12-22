import { ReconciliationFinanceDataService } from './reconciliation-finance-data.service';

describe('ReconciliationFinanceDataService', () => {
  it('gom số hiện tại theo cặp và theo dòng tiền', async () => {
    const manager = {
      query: jest
        .fn()
        .mockResolvedValueOnce([
          {
            id: 'v1',
            partner_id: null,
            classification: null,
            purpose: null,
            branch_ids: ['b1'],
            note: ' a ',
          },
        ])
        .mockResolvedValueOnce([
          { source_id: 'v1', target_id: 'i1', amount: 400 },
        ]),
    };
    const service = new ReconciliationFinanceDataService({ manager } as never);
    const { current, pairs } = await service.current(['v1']);
    expect([...pairs.keys()]).toEqual(['v1|i1']);
    expect(current.links.get('v1|i1')).toBe(400);
    expect(current.fields.get('v1')).toMatchObject({
      branchIds: 'b1',
      note: 'a',
    });
  });

  it('mã hóa đơn khớp nhiều dòng thì bỏ, danh sách rỗng thì không truy vấn', async () => {
    const dataSource = {
      query: jest.fn(async () => [
        { id: 'i1', cash_direction: 'IN', code: 'A' },
        { id: 'i2', cash_direction: 'IN', code: 'A' },
        { id: 'i3', cash_direction: 'OUT', code: 'A' },
      ]),
    };
    const service = new ReconciliationFinanceDataService(dataSource as never);
    expect((await service.invoicesByCode([])).size).toBe(0);
    expect(dataSource.query).not.toHaveBeenCalled();
    expect([...(await service.invoicesByCode(['A']))]).toEqual([
      ['OUT|A', 'i3'],
    ]);
  });
});

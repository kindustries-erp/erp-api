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
        .mockResolvedValueOnce([{ id: 'i1', purposeId: 'c1', note: null }])
        .mockResolvedValueOnce([
          { source_id: 'v1', target_id: 'i1', amount: 400 },
        ]),
    };
    const service = new ReconciliationFinanceDataService({ manager } as never);
    const { current, pairs } = await service.current(['v1', 'i1']);
    expect([...pairs.keys()]).toEqual(['v1|i1']);
    expect(current.links.get('v1|i1')).toBe(400);
    expect(current.fields.get('v1')).toMatchObject({
      branchIds: 'b1',
      note: 'a',
    });
    expect(current.fields.get('i1')).toEqual({
      invoicePurpose: 'c1',
      invoiceNote: null,
    });
  });
});

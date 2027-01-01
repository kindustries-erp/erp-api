import {
  webInvoice,
  webSource,
} from '../testing/reconciliation-finance-web.fixtures';
import { ReconciliationFinanceWebDataService } from './reconciliation-finance-web-data.service';

describe('ReconciliationFinanceWebDataService', () => {
  const { account: _a, loan: _l, ...base } = webSource({});
  const row = {
    ...base,
    correspondentAccount: null,
    bankAccount: 'TCB 1',
    cashBook: '',
  };
  const { elsewhere: _e, ...invoice } = webInvoice({});

  const setup = (sources: object[]) => {
    const query = jest
      .fn()
      .mockResolvedValueOnce(sources)
      .mockResolvedValueOnce([invoice])
      .mockResolvedValueOnce([{ id: 'i1', amount: 1e6 }]);
    const pair = { source_id: 's1', target_id: 'i1', amount: 2e6, note: null };
    const data = {
      pairs: jest.fn().mockResolvedValue([pair]),
      garagePairs: jest
        .fn()
        .mockResolvedValue(
          new Map([['s1|i1', { caseId: 'k', caseCode: 'GR-1' }]]),
        ),
      partners: jest.fn().mockResolvedValue([]),
      branches: jest.fn().mockResolvedValue([]),
    };
    return {
      query,
      service: new ReconciliationFinanceWebDataService(
        { query } as never,
        data as never,
      ),
    };
  };
  const scope = {
    sourceType: 'BANK' as const,
    dateFrom: '2026-08-01',
    dateTo: '2026-08-31',
    branchId: 'b1',
  };

  it('lấy chứng từ cả năm, phần cấn nơi khác và cặp của phiếu garage', async () => {
    const { service, query } = setup([row]);
    const web = await service.collect(scope);
    expect(query.mock.calls[0][1]).toEqual(
      expect.arrayContaining(['BANK', '2025-10-01', '2026-12-31', 'b1']),
    );
    expect(web.invoices[0].elsewhere).toBe(1e6);
    expect(web.pairs[0].garage).toEqual({ caseId: 'k', caseCode: 'GR-1' });
    expect(web.sources[0]).toMatchObject({ account: 'TCB 1', loan: false });
    expect(web.sources[0]).not.toHaveProperty('correspondentAccount');
  });

  it('quá nhiều dòng tiền thì báo chọn kỳ ngắn hơn', async () => {
    const { service } = setup(Array.from({ length: 20_001 }, () => row));
    await expect(service.collect(scope)).rejects.toThrow('kỳ ngắn hơn');
  });
});

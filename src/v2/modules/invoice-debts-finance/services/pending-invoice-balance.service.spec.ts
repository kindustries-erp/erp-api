import type { DataSource } from 'typeorm';
import type { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import { PendingInvoiceBalanceService } from './pending-invoice-balance.service';

const setup = (defaults: object) => {
  const query = jest.fn((sql: string, _params: unknown[]) =>
    Promise.resolve(
      sql.includes('count(*)')
        ? [{ total: '1', balance: '900.00', pending_balance: '900.00' }]
        : [
            {
              id: 'p1:pq',
              partner_id: 'p1',
              branch_id: 'pq',
              tax_code: null,
              partner_name: 'NCC',
              branch_code: 'PQ',
              branch_name: 'Phú Quốc',
              balance: '900.00',
              pending_balance: '900.00',
              first_entry_date: '2026-12-25',
              last_entry_date: '2026-12-25',
            },
          ],
    ),
  );
  const service = new PendingInvoiceBalanceService(
    { query, manager: {} } as unknown as DataSource,
    {
      defaults: jest.fn().mockResolvedValue(defaults),
    } as unknown as PostingRuleReaderService,
  );
  return { service, query };
};

describe('PendingInvoiceBalanceService', () => {
  const accounts = { purchaseAccrualId: 'a335', saleAccrualId: 'a3387' };

  it('bên mua đọc 335, bên bán đọc 3387, lọc chi nhánh và từ khóa bằng tham số', async () => {
    const { service, query } = setup(accounts);
    const result = await service.list(
      { search: ' 50% ', page: 2, pageSize: 10 },
      'pq',
    );
    expect(query.mock.calls[1][1]).toEqual(['a335', 'pq', '%50\\%%', 10, 10]);
    expect(result.items[0]).toMatchObject({ balance: 900, branchCode: 'PQ' });
    expect(result.extraData).toEqual({
      accountId: 'a335',
      totalBalance: 900,
      totalPendingBalance: 900,
    });
    await service.list({ partner_type: 'CUSTOMER' });
    expect(query.mock.calls[2][1]).toEqual(['a3387', null, null]);
  });

  it('danh mục chưa có TK treo thì trả danh sách rỗng, không truy vấn', async () => {
    const { service, query } = setup({});
    const result = await service.list({});
    expect(result.items).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });
});

import type { EntityManager } from 'typeorm';
import { JOURNAL_SOURCE_TYPES } from '@/v2/core/flows/posting';
import { ServiceCasePostingAdapter } from './stock/service-case-posting.adapter';
import { StockIssuePostingAdapter } from './stock/stock-issue-posting.adapter';
import { StockPostingSourceAdapter } from './stock-posting-source.adapter';

const ENV = 'GARAGE_CASE_STOCK_ISSUE_FROM';
const range = { dateFrom: '2026-12-01', dateTo: '2026-12-31', ids: ['i1'] };
const managerOf = (...results: unknown[][]) => {
  const query = jest.fn();
  results.forEach((r) => query.mockResolvedValueOnce(r));
  query.mockResolvedValue([]);
  return { query, manager: { query } as unknown as EntityManager };
};

describe('StockIssuePostingAdapter', () => {
  const header = {
    id: 'i1',
    document_no: 'GSI-1',
    entry_date: '2026-12-22',
    partner_name: null,
    branch_id: 'pq',
    case_code: null,
    has_invoice: false,
  };

  it('find: lọc ngày, id, giới hạn bằng tham số và đọc dòng từ sổ kho', async () => {
    const { manager, query } = managerOf(
      [header],
      [
        {
          document_id: 'i1',
          invoice_flag: 0,
          is_in: false,
          amount: 10,
          inventory_account_id: '156',
          cogs_account_id: '632',
        },
      ],
    );
    const found = await new StockIssuePostingAdapter().find(manager, range, 5);
    expect(query.mock.calls[0][0]).toContain(`v.status = 'POSTED'`);
    // Hóa đơn bán đã xóa hoặc đã hủy không tính là có hóa đơn.
    expect(query.mock.calls[0][0]).toContain('inv.is_deleted = false');
    expect(query.mock.calls[0][1]).toEqual([
      '2026-12-01',
      '2026-12-31',
      ['i1'],
      5,
      0,
    ]);
    expect(query.mock.calls[1][1]).toEqual(['GARAGE_STOCK_ISSUE', ['i1']]);
    expect(found).toHaveLength(1);
    expect(found[0].total).toBe(10);
  });

  it('find: chứng từ không có giá trị không chiếm giới hạn, đọc tiếp trang sau', async () => {
    const row = {
      invoice_flag: 0,
      is_in: false,
      amount: 10,
      inventory_account_id: '156',
      cogs_account_id: '632',
    };
    const { manager, query } = managerOf(
      [header],
      [{ ...row, document_id: 'i1', amount: 0 }],
      [{ ...header, id: 'i2' }],
      [{ ...row, document_id: 'i2' }],
    );
    const found = await new StockIssuePostingAdapter().find(manager, range, 1);
    expect(found.map((source) => source.sourceId)).toEqual(['i2']);
    expect((query.mock.calls[2][1] as unknown[]).slice(-2)).toEqual([1, 1]);
  });

  it('load: phiếu không còn hiệu lực trả null, không đọc sổ', async () => {
    const { manager, query } = managerOf([]);
    expect(await new StockIssuePostingAdapter().load(manager, 'x')).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe('ServiceCasePostingAdapter', () => {
  afterEach(() => {
    delete process.env[ENV];
  });

  it('chưa đặt ngày bật thì không đọc gì', async () => {
    const { manager, query } = managerOf();
    const adapter = new ServiceCasePostingAdapter({} as never);
    expect(await adapter.find(manager, range, 5)).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it('đã bật: chỉ phiếu hoàn thành, tạo từ ngày bật, không có hóa đơn bán hiệu lực', async () => {
    process.env[ENV] = '2026-12-21';
    const { manager, query } = managerOf([]);
    await new ServiceCasePostingAdapter({} as never).load(manager, 'c1');
    const sql = String(query.mock.calls[0][0]);
    expect(sql).toContain(`c.status = 'COMPLETED'`);
    expect(sql).toContain('c.created_at >=');
    expect(sql).toMatch(/NOT EXISTS/);
  });
});

describe('StockPostingSourceAdapter', () => {
  const stub = (sourceType: string, count: number) => ({
    sourceType,
    find: jest.fn(async (_m: unknown, _r: unknown, limit: number) =>
      Array.from({ length: Math.min(count, limit) }, () => ({ sourceType })),
    ),
    load: jest.fn().mockResolvedValue({ sourceType }),
  });

  it('gom các loại nguồn, dừng khi đủ giới hạn; load đúng loại', async () => {
    const parts = [
      stub('STOCK_ISSUE', 2),
      stub('GOODS_RECEIPT', 2),
      stub('STOCK_RECEIPT', 1),
      stub('STOCK_ADJUSTMENT', 1),
      stub('SERVICE_CASE', 1),
      stub('PURCHASE_ACCEPTANCE', 1),
      stub('GARAGE_PAYMENT', 1),
      stub('STOCK_TRANSFER', 1),
      stub('RECEIPT_NO_INVOICE', 1),
      stub('ASSET_RECEIPT', 1),
      stub('ASSET_DEPRECIATION', 1),
      stub('ASSET_MOVEMENT', 1),
      stub('PAYROLL_RUN', 1),
    ];
    const adapter = new StockPostingSourceAdapter(
      ...(parts as unknown as ConstructorParameters<
        typeof StockPostingSourceAdapter
      >),
    );
    const manager = {} as EntityManager;
    expect(await adapter.find(manager, range, 100)).toHaveLength(15);
    expect(await adapter.find(manager, range, 3)).toHaveLength(3);
    await adapter.load(manager, 'SERVICE_CASE', 'c1');
    expect(parts[4].load).toHaveBeenCalledWith(manager, 'c1');
    expect(await adapter.load(manager, 'INVOICE', 'x')).toBeNull();
    expect(adapter.sourceTypes).toHaveLength(13);
  });
});

describe('JOURNAL_SOURCE_TYPES', () => {
  it('tên nguồn vừa cột source_type varchar(20)', () => {
    for (const type of JOURNAL_SOURCE_TYPES) {
      expect(type.length).toBeLessThanOrEqual(20);
    }
  });
});

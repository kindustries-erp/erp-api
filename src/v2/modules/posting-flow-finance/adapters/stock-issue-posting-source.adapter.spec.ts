import type { EntityManager } from 'typeorm';
import {
  StockIssuePostingSourceAdapter,
  toStockIssueSource,
  type StockIssueHeaderRow,
  type StockIssueLineRow,
} from './stock-issue-posting-source.adapter';

const header = (
  patch: Partial<StockIssueHeaderRow> = {},
): StockIssueHeaderRow => ({
  id: 'i1',
  voucher_no: 'GSI-20261222-001',
  voucher_date: '2026-12-22',
  partner_name: ' Khách A ',
  case_code: 'GR-PDV2612-0001',
  branch_id: 'b1',
  has_invoice: false,
  ...patch,
});

const line = (patch: Partial<StockIssueLineRow> = {}): StockIssueLineRow => ({
  voucher_id: 'i1',
  item_code: 'PT-000001',
  amount: '300.00',
  inventory_account_id: null,
  cogs_account_id: null,
  group_inventory_account_id: '156',
  group_cogs_account_id: '632',
  group_is_active: true,
  ...patch,
});

describe('toStockIssueSource', () => {
  it('Nợ giá vốn / Có hàng tồn theo tài khoản nhóm, gộp các mã cùng tài khoản', () => {
    const source = toStockIssueSource(header(), [
      line(),
      line({ item_code: 'PT-000002', amount: 200 }),
    ])!;
    expect(source).toMatchObject({
      sourceType: 'STOCK_ISSUE',
      sourceId: 'i1',
      scope: 'STOCK',
      direction: 'OUT',
      total: 500,
      date: '2026-12-22',
      reference: 'GSI-20261222-001',
      subjectName: 'Khách A',
      branchIds: ['b1'],
      warnings: [],
    });
    expect(source.lines).toEqual([
      { side: 'DEBIT', accountId: '632', amount: 500 },
      { side: 'CREDIT', accountId: '156', amount: 500 },
    ]);
    expect(source.description).toContain('GR-PDV2612-0001');
  });

  it('tài khoản ghi đè trên mã hàng thắng tài khoản nhóm, tách thành dòng riêng', () => {
    const source = toStockIssueSource(header(), [
      line(),
      line({
        item_code: 'PT-000002',
        amount: 200,
        inventory_account_id: '1562',
      }),
    ])!;
    expect(source.lines).toEqual([
      { side: 'DEBIT', accountId: '632', amount: 500 },
      { side: 'CREDIT', accountId: '156', amount: 300 },
      { side: 'CREDIT', accountId: '1562', amount: 200 },
    ]);
  });

  it('Y = 1 khi phiếu dịch vụ có hóa đơn bán ra liên kết, ngược lại 0', () => {
    expect(toStockIssueSource(header(), [line()])!.invoiceFlag).toBe(0);
    expect(
      toStockIssueSource(header({ has_invoice: true }), [line()])!.invoiceFlag,
    ).toBe(1);
  });

  it('phiếu dịch vụ không có chi nhánh thì branchIds rỗng', () => {
    expect(
      toStockIssueSource(header({ branch_id: null }), [line()])!.branchIds,
    ).toEqual([]);
  });

  it.each([
    [
      'mã hàng không có trong danh mục, không nhóm',
      {
        group_inventory_account_id: null,
        group_cogs_account_id: null,
        group_is_active: null,
      },
    ],
    ['nhóm đã ngừng dùng', { group_is_active: false }],
    ['nhóm thiếu tài khoản giá vốn', { group_cogs_account_id: null }],
  ])(
    '%s: cảnh báo ITEM_ACCOUNT_MISSING, dòng để trống tài khoản',
    (_, patch) => {
      const source = toStockIssueSource(header(), [line(patch)])!;
      expect(source.warnings).toEqual(['ITEM_ACCOUNT_MISSING']);
      expect(source.lines!.some((l) => l.accountId === null)).toBe(true);
      const debit = source.lines!.filter((l) => l.side === 'DEBIT');
      const credit = source.lines!.filter((l) => l.side === 'CREDIT');
      expect(debit.reduce((s, l) => s + l.amount, 0)).toBe(300);
      expect(credit.reduce((s, l) => s + l.amount, 0)).toBe(300);
    },
  );

  it('phiếu không có giá trị (giá vốn 0) thì không hạch toán', () => {
    expect(toStockIssueSource(header(), [line({ amount: 0 })])).toBeNull();
    expect(toStockIssueSource(header(), [])).toBeNull();
  });

  it('cộng tiền theo xu, không lệch số lẻ', () => {
    const source = toStockIssueSource(header(), [
      line({ amount: '0.10' }),
      line({ amount: '0.20' }),
    ])!;
    expect(source.total).toBe(0.3);
    expect(source.lines![0].amount).toBe(0.3);
  });
});

describe('StockIssuePostingSourceAdapter', () => {
  const setup = (headers: object[], lines: object[] = []) => {
    const query = jest
      .fn()
      .mockResolvedValueOnce(headers)
      .mockResolvedValueOnce(lines);
    return {
      query,
      manager: { query } as unknown as EntityManager,
      adapter: new StockIssuePostingSourceAdapter(),
    };
  };

  it('find: chỉ phiếu POSTED sinh từ phiếu dịch vụ, lọc ngày, ids và giới hạn bằng tham số', async () => {
    const { adapter, manager, query } = setup([header()], [line()]);
    const found = await adapter.find(
      manager,
      { dateFrom: '2026-12-01', dateTo: '2026-12-31', ids: ['i1'] },
      501,
    );
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain(`v.status = 'POSTED'`);
    expect(sql).toContain(`v.source_type = 'GARAGE_CASE'`);
    expect(sql).toContain('v.is_deleted = false');
    expect(params).toEqual(['2026-12-01', '2026-12-31', ['i1'], 501]);
    expect(query.mock.calls[1][1]).toEqual([['i1']]);
    expect(found).toHaveLength(1);
    expect(found[0].sourceId).toBe('i1');
  });

  it('find: không có phiếu thì không truy vấn dòng', async () => {
    const { adapter, manager, query } = setup([]);
    expect(
      await adapter.find(
        manager,
        { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
        10,
      ),
    ).toEqual([]);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][1][2]).toBeNull();
  });

  it('load: sai loại nguồn trả null, không truy vấn', async () => {
    const { adapter, manager, query } = setup([header()], [line()]);
    expect(await adapter.load(manager, 'INVOICE', 'i1')).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it('load: phiếu đã hủy hoặc không còn (không có dòng header) trả null', async () => {
    const { adapter, manager } = setup([]);
    expect(await adapter.load(manager, 'STOCK_ISSUE', 'i1')).toBeNull();
  });

  it('load: trả nguồn của đúng phiếu', async () => {
    const { adapter, manager, query } = setup([header()], [line()]);
    const source = await adapter.load(manager, 'STOCK_ISSUE', 'i1');
    expect(query.mock.calls[0][1]).toEqual(['i1']);
    expect(source?.total).toBe(300);
  });
});

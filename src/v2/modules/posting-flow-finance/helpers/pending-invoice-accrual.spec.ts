import {
  type AccrualInvoiceItem,
  accruedCasesSql,
  accruesOn,
  caseAccruedSql,
  casePostsSql,
  invoiceAccrualFrom,
  issueHasInvoiceSql,
  purchaseAccrualParts,
  saleAccrualParts,
} from './pending-invoice-accrual';
import {
  type InvoiceItemRow,
  type InvoiceSourceRow,
  toInvoiceSource,
} from './posting-source.mapper';
import type { InvoiceOffsetRow } from './invoice-offset.mapper';

const item = (patch: Partial<AccrualInvoiceItem> = {}): AccrualInvoiceItem => ({
  itemCode: 'PT-1',
  qty: 2,
  amount: 200,
  inventoryAccountId: '156',
  offsetAmount: 0,
  offsetExcess: 0,
  ...patch,
});
const receipt = {
  invoice_id: 'i1',
  branch_id: 'pq',
  item_code: 'PT-1',
  qty: '2',
  amount: '200',
  before_start: false,
};
const accountsRow = {
  inventory_account_id: '156',
  revenue_account_id: '511',
  cogs_account_id: '632',
  group_inventory_account_id: null,
  group_revenue_account_id: null,
  group_cogs_account_id: null,
  group_is_active: null,
};

describe('ngày bật ghi treo', () => {
  it('chỉ nhận đúng dạng YYYY-MM-DD, còn lại là tắt', () => {
    expect(invoiceAccrualFrom(' 2026-12-25 ')).toBe('2026-12-25');
    for (const raw of ['', '2026-13-45', "2026-12-25' OR 1=1", '25/12/2026']) {
      expect(invoiceAccrualFrom(raw)).toBeNull();
    }
    expect(accruesOn('2026-12-25', '2026-12-25')).toBe(true);
    expect(accruesOn('2026-12-24', '2026-12-25')).toBe(false);
    expect(accruesOn('2026-12-25', null)).toBe(false);
  });

  it('tắt thì phiếu dịch vụ và giá vốn giữ điều kiện cũ', () => {
    expect(caseAccruedSql(null)).toBe('false');
    expect(casePostsSql(null)).toMatch(/^\(false OR NOT EXISTS/);
    expect(issueHasInvoiceSql(null, 'd')).not.toContain('wantsInvoice');
  });

  it('bật: phiếu muốn xuất hóa đơn, chưa gắn hóa đơn trước lúc hoàn thành', () => {
    const sql = caseAccruedSql('2026-12-25');
    expect(sql).toContain("'wantsInvoice'");
    expect(sql).toContain(">= '2026-12-25'");
    expect(sql).toContain('k.created_at < coalesce(c.completed_at');
    expect(issueHasInvoiceSql('2026-12-25', 'd')).toContain(
      "d >= '2026-12-25'",
    );
  });

  it('mỗi phiếu chỉ tất toán ở hóa đơn hiệu lực gắn sớm nhất', () => {
    const sql = accruedCasesSql(new Date('2026-12-21'), '2026-12-25', 'NULL');
    expect(sql).toContain('DISTINCT ON (c.id)');
    expect(sql).toContain('ORDER BY c.id, k.created_at, k.id');
    expect(sql).toContain('inv.is_deleted = false');
  });
});

describe('purchaseAccrualParts', () => {
  const run = (items: AccrualInvoiceItem[], receipts = [receipt]) =>
    purchaseAccrualParts(items, { accountId: '335', receipts });

  it('dòng đã ghép mã tất toán TK treo, khớp giá thì không cảnh báo', () => {
    expect(run([item()])).toEqual({
      itemLines: [{ accountId: '335', amount: 200 }],
      extraLines: [],
      warnings: [],
      branchIds: ['pq'],
    });
  });

  it('đơn giá lệch phiếu nhập thì cảnh báo; hóa đơn chỉ một phần số lượng cùng giá thì không', () => {
    expect(run([item({ amount: 220 })]).warnings).toEqual([
      'ACCRUAL_PRICE_DIFF',
    ]);
    expect(run([item({ qty: 1, amount: 100 })]).warnings).toEqual([]);
    expect(run([item({ itemCode: 'PT-9', amount: 999 })]).warnings).toEqual([]);
  });

  it('hàng nhập trước ngày bật chưa ghi treo thì vào hàng tồn, phần nhập sau tất toán TK treo', () => {
    const old = { ...receipt, qty: '3', amount: '300', before_start: true };
    const { itemLines, warnings } = run(
      [item({ qty: 2, amount: 200 }), item({ qty: 3, amount: 300 })],
      [old, receipt],
    );
    expect(itemLines).toEqual([
      { accountId: '156', amount: 200 },
      { accountId: '156', amount: 100 },
      { accountId: '335', amount: 200 },
    ]);
    expect(warnings).toEqual([]);
  });

  it('phần bù phiếu nhập không hóa đơn vẫn vào hàng tồn, phần còn lại vào TK treo', () => {
    const { itemLines } = run(
      [item({ amount: 300, offsetAmount: 120, offsetExcess: 20 })],
      [],
    );
    expect(itemLines).toEqual([
      { accountId: '156', amount: 100 },
      { accountId: '335', amount: 180 },
    ]);
  });
});

describe('saleAccrualParts', () => {
  const row = {
    invoice_id: 'o1',
    case_id: 'c1',
    case_code: 'GR-1',
    branch_id: 'pq',
    amount: '540.00',
    partner_id: 'kh',
  };
  const context = { accountId: '3387', receivableId: '131', cases: [row] };

  it('Nợ TK treo / Có 131 đúng số đã treo, sổ có hóa đơn', () => {
    const { extraLines } = saleAccrualParts('12', 'kh', context);
    expect(extraLines).toEqual([
      expect.objectContaining({
        side: 'DEBIT',
        accountId: '3387',
        amount: 540,
        invoiceFlag: 1,
      }),
      expect.objectContaining({
        side: 'CREDIT',
        accountId: '131',
        amount: 540,
        invoiceFlag: 1,
      }),
    ]);
    expect(extraLines[0]).not.toHaveProperty('partnerId');
  });

  it('người mua trên hóa đơn khác khách của phiếu: hai dòng mang khách của phiếu', () => {
    const { extraLines } = saleAccrualParts('12', 'bao-hiem', context);
    expect(extraLines.map((l) => l.partnerId)).toEqual(['kh', 'kh']);
  });
});

describe('toInvoiceSource với phần treo', () => {
  const invoice: InvoiceSourceRow = {
    id: 'i1',
    direction: 'IN',
    invoice_no: '12',
    serial_no: null,
    invoice_date: '2026-12-25',
    description: null,
    seller_name: 'NCC',
    buyer_name: 'KH',
    partner_id: 'p1',
    total_amount: 220,
    pre_vat_amount: 200,
    vat_amount: 20,
    branch_ids: null,
    branch_id: null,
    category_code: null,
  };
  const items: InvoiceItemRow[] = [
    {
      ...accountsRow,
      invoice_id: 'i1',
      link_id: 'l1',
      item_code: 'PT-1',
      qty: 2,
      amount: 200,
    },
  ];
  const purchase = { accountId: '335', receipts: [receipt] };

  it('hóa đơn mua: Nợ 335 thay cho hàng tồn, trống chi nhánh thì theo phiếu nhập', () => {
    const source = toInvoiceSource(
      invoice,
      items,
      'garage',
      undefined,
      undefined,
      {
        purchase,
      },
    );
    expect(source.itemLines).toEqual([{ accountId: '335', amount: 200 }]);
    expect(source.branchIds).toEqual(['pq']);
    expect(source.warnings).toBeUndefined();
  });

  it('hóa đơn mua khác chi nhánh với phiếu nhập thì cảnh báo', () => {
    const source = toInvoiceSource(
      { ...invoice, branch_ids: ['garage'] },
      items,
      'garage',
      undefined,
      undefined,
      { purchase },
    );
    expect(source.branchIds).toEqual(['garage']);
    expect(source.warnings).toEqual(['BRANCH_MISMATCH']);
  });

  it('bù hết dòng: chỉ còn hàng tồn, không đụng 335', () => {
    const offset: InvoiceOffsetRow = {
      ...accountsRow,
      invoice_id: 'i1',
      link_id: 'l1',
      branch_id: 'pq',
      amount: 200,
      invoice_amount: 200,
      partner_id: 'p1',
    };
    const source = toInvoiceSource(
      invoice,
      items,
      'garage',
      undefined,
      { rows: [offset], payableId: '331' },
      { purchase: { accountId: '335', receipts: [] } },
    );
    expect(source.itemLines).toEqual([{ accountId: '156', amount: 200 }]);
  });

  it('hóa đơn bán: giữ dòng doanh thu, thêm cặp tất toán 3387; hóa đơn mua không nhận phần bán', () => {
    const sale = {
      accountId: '3387',
      receivableId: '131',
      cases: [
        {
          invoice_id: 'i1',
          case_id: 'c1',
          case_code: 'GR-1',
          branch_id: 'pq',
          amount: 220,
          partner_id: 'p1',
        },
      ],
    };
    const out = toInvoiceSource(
      { ...invoice, direction: 'OUT' },
      [],
      null,
      undefined,
      undefined,
      { sale },
    );
    expect(out.extraLines?.map((l) => [l.side, l.accountId, l.amount])).toEqual(
      [
        ['DEBIT', '3387', 220],
        ['CREDIT', '131', 220],
      ],
    );
    expect(out.branchIds).toEqual(['pq']);
    expect(
      toInvoiceSource(invoice, [], null, undefined, undefined, { sale })
        .extraLines,
    ).toBeUndefined();
  });
});

import {
  toCashflowSource,
  toInvoiceSource,
  type CashflowSourceRow,
  type InvoiceSourceRow,
} from './posting-source.mapper';

const invoice: InvoiceSourceRow = {
  id: 'i1',
  direction: 'IN',
  invoice_no: '12',
  serial_no: 'C26T',
  invoice_date: '2026-12-01',
  description: null,
  seller_name: 'NCC A',
  buyer_name: 'Công ty',
  total_amount: '110.00',
  pre_vat_amount: '100.00',
  vat_amount: '10.00',
  branch_ids: [],
  branch_id: 'b1',
  category_code: 'VF_PARTS',
};

const cashflow: CashflowSourceRow = {
  id: 'v1',
  source_type: 'BANK',
  voucher_type: 'PAYMENT',
  voucher_code: 'BN-1',
  trans_date: '2026-12-02',
  document_date: '2026-12-02',
  amount: '500.00',
  note: null,
  description: 'CK tien hang',
  reference_number: null,
  correspondent_name: null,
  partner_name: 'NCC A',
  classification: 'OPERATING',
  purpose: 'SUPPLIER_PAYMENT',
  money_account_id: 'acc-112',
  branch_ids: ['b1', 'b2'],
  branch_id: 'b1',
};

describe('posting source mappers', () => {
  it('maps a purchase invoice with the seller as subject', () => {
    expect(toInvoiceSource(invoice)).toMatchObject({
      direction: 'IN',
      classificationCode: 'VF_PARTS',
      total: 110,
      preVat: 100,
      vat: 10,
      subjectName: 'NCC A',
      reference: '12-C26T',
      description: '12-C26T_Hạch toán hóa đơn 12',
      branchIds: ['b1'],
    });
  });

  it('maps a payment to direction OUT with the purpose code', () => {
    expect(toCashflowSource(cashflow, [])).toMatchObject({
      sourceType: 'BANK',
      direction: 'OUT',
      classificationCode: 'OPERATING:SUPPLIER_PAYMENT',
      total: 500,
      moneyAccountId: 'acc-112',
      description: 'CK tien hang',
      reference: 'BN-1',
      branchIds: ['b1', 'b2'],
    });
  });

  it('leaves the code empty until both classification parts exist', () => {
    expect(
      toCashflowSource({ ...cashflow, purpose: null }, []).classificationCode,
    ).toBeNull();
  });

  it('hóa đơn luôn là giao dịch có hóa đơn (Y = 1)', () => {
    expect(toInvoiceSource(invoice).invoiceFlag).toBe(1);
    expect(toInvoiceSource({ ...invoice, direction: 'OUT' }).invoiceFlag).toBe(
      1,
    );
  });

  it.each([
    [true, 1],
    [false, 0],
    [null, null],
    [undefined, null],
  ])('phiếu thu chi has_invoice = %s cho cờ hóa đơn %s', (hasInvoice, flag) => {
    expect(
      toCashflowSource({ ...cashflow, has_invoice: hasInvoice }, [])
        .invoiceFlag,
    ).toBe(flag);
  });
});

describe('toCashflowSource: cờ hóa đơn phần chưa cấn theo trạng thái hóa đơn', () => {
  it.each([
    ['HAS', 0, 1],
    ['PENDING', 0, 1],
    ['NONE', 1, 0],
    [null, 0, 0],
    [null, 1, 1],
  ])('invoice_status %s, Loại sổ Y=%s → Y=%s', (status, moneyFlag, flag) => {
    const row = {
      ...cashflow,
      invoice_status: status,
      money_branch_id: 'b-dt',
      money_invoice_flag: moneyFlag,
    };
    expect(toCashflowSource(row, []).invoiceFlag).toBe(flag);
  });

  it('trạng thái hóa đơn ưu tiên hơn has_invoice cũ', () => {
    expect(
      toCashflowSource(
        { ...cashflow, invoice_status: 'NONE', has_invoice: true },
        [],
      ).invoiceFlag,
    ).toBe(0);
  });
});

describe('toCashflowSource: ghim vế tiền theo danh mục', () => {
  it('ghim TK tiền vào chi nhánh và Loại sổ của danh mục', () => {
    expect(
      toCashflowSource(
        { ...cashflow, money_branch_id: 'b-dt', money_invoice_flag: 0 },
        [],
      ).pinnedDimensions,
    ).toEqual([{ accountId: 'acc-112', branchId: 'b-dt', invoiceFlag: 0 }]);
    expect(
      toCashflowSource(
        {
          ...cashflow,
          money_branch_id: 'b-dt',
          money_invoice_flag: '1' as never,
        },
        [],
      ).pinnedDimensions,
    ).toEqual([{ accountId: 'acc-112', branchId: 'b-dt', invoiceFlag: 1 }]);
  });

  it('không gắn danh mục (TK tiền mặc định) thì không ghim', () => {
    expect(toCashflowSource(cashflow, []).pinnedDimensions).toEqual([]);
    expect(
      toCashflowSource({ ...cashflow, money_branch_id: 'b-dt' }, [])
        .pinnedDimensions,
    ).toEqual([]);
  });
});

describe('toInvoiceSource: dòng đã ghép mã hàng garage', () => {
  const item = {
    invoice_id: 'i1',
    amount: '100.00',
    inventory_account_id: null,
    revenue_account_id: '5111',
    cogs_account_id: null,
    group_inventory_account_id: '1563',
    group_revenue_account_id: null,
    group_cogs_account_id: null,
    group_is_active: true,
  };

  it('mua lấy tài khoản hàng tồn kho, bán lấy tài khoản doanh thu của mã hàng', () => {
    expect(toInvoiceSource(invoice, [item], 'b1').itemLines).toEqual([
      { accountId: '1563', amount: 100 },
    ]);
    expect(
      toInvoiceSource({ ...invoice, direction: 'OUT' }, [item], 'b1').itemLines,
    ).toEqual([{ accountId: '5111', amount: 100 }]);
  });

  it('hóa đơn trống chi nhánh lấy chi nhánh garage; không có hàng garage thì vẫn để trống', () => {
    const blank = { ...invoice, branch_id: null };
    expect(toInvoiceSource(blank, [item], 'pq').branchIds).toEqual(['pq']);
    expect(toInvoiceSource(blank).branchIds).toEqual([]);
  });

  it('hóa đơn mua ở chi nhánh khác: giữ chi nhánh và cảnh báo lệch', () => {
    const source = toInvoiceSource(invoice, [item], 'pq');
    expect(source.branchIds).toEqual(['b1']);
    expect(source.warnings).toEqual(['BRANCH_MISMATCH']);
    expect(
      toInvoiceSource({ ...invoice, direction: 'OUT' }, [item], 'pq').warnings,
    ).toBeUndefined();
  });
});

describe('toInvoiceSource: hóa đơn mua gắn đơn đã xác nhận nhận hàng', () => {
  const accepted = (amount: string, branch = 'b1') => ({
    invoice_id: 'i1',
    amount,
    branch_id: branch,
    inventory_account_id: null,
    revenue_account_id: null,
    cogs_account_id: '6422',
    group_inventory_account_id: null,
    group_revenue_account_id: null,
    group_cogs_account_id: null,
    group_is_active: true,
  });

  it('ghi chi phí vào sổ có hóa đơn và đảo phần đã nhận ở sổ không hóa đơn', () => {
    const source = toInvoiceSource(invoice, [], null, {
      rows: [accepted('60.00'), accepted('40.00')],
      payableId: '331',
    });
    expect(source.itemLines).toEqual([
      { accountId: '6422', amount: 60 },
      { accountId: '6422', amount: 40 },
    ]);
    expect(
      source.extraLines?.map((l) => [
        l.side,
        l.accountId,
        l.amount,
        l.invoiceFlag,
      ]),
    ).toEqual([
      ['CREDIT', '6422', 60, 0],
      ['CREDIT', '6422', 40, 0],
      ['DEBIT', '331', 100, 0],
    ]);
  });

  it('không có phần đã nhận hoặc là hóa đơn bán thì giữ cách ghi cũ', () => {
    expect(toInvoiceSource(invoice).extraLines).toBeUndefined();
    const sale = toInvoiceSource({ ...invoice, direction: 'OUT' }, [], null, {
      rows: [accepted('60.00')],
      payableId: '331',
    });
    expect(sale.extraLines).toBeUndefined();
    expect(sale.itemLines).toBeUndefined();
  });

  it('đơn mua khác chi nhánh với hóa đơn thì cảnh báo lệch chi nhánh', () => {
    const source = toInvoiceSource(invoice, [], null, {
      rows: [accepted('60.00', 'b9')],
      payableId: '331',
    });
    expect(source.warnings).toContain('BRANCH_MISMATCH');
  });
});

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

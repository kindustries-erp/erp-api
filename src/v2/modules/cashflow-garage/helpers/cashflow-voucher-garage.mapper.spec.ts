import type { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import { toCashflowVoucherRow } from './cashflow-voucher-garage.mapper';

describe('toCashflowVoucherRow', () => {
  it('số tiền thành number, null hóa trường rỗng, không lộ cột nội bộ', () => {
    const row = toCashflowVoucherRow({
      id: 'v1',
      branchExternalId: 'b1',
      voucherCode: 'PT-1',
      voucherType: 'RECEIPT',
      status: 'PAID',
      transDate: '2026-11-17',
      amount: '1500000.50',
      payerType: 'KH',
      source: 'MANUAL',
      isAutoExpected: false,
      createdAt: new Date('2026-11-17T01:00:00Z'),
      pnlPeriodYear: 2026,
      erpBankTransactionId: 'secret',
    } as unknown as CashflowVoucherGarage);
    expect(row).toMatchObject({
      amount: 1500000.5,
      direction: 'IN',
      caseId: null,
      note: null,
      createdAt: '2026-11-17T01:00:00.000Z',
    });
    expect(row).not.toHaveProperty('pnlPeriodYear');
    expect(row).not.toHaveProperty('erpBankTransactionId');
    expect(row).not.toHaveProperty('erpCashVoucherId');
    expect(row.cashflowManagementId).toBeNull();
  });

  it('trả thông tin chuyển khoản QR, trống thì null', () => {
    const base = {
      id: 'v2',
      voucherType: 'PAYMENT',
      amount: '100',
      createdAt: new Date('2026-12-04T01:00:00Z'),
    };
    const withQr = toCashflowVoucherRow({
      ...base,
      qrBankBin: '970436',
      qrBankCode: 'VCB',
      qrAccountNumber: '0123456789',
      qrAccountName: 'NGUYEN VAN A',
      qrTransferContent: 'PC-1',
    } as unknown as CashflowVoucherGarage);
    expect(withQr).toMatchObject({
      qrCompanyAccountId: null,
      qrBankBin: '970436',
      qrAccountNumber: '0123456789',
      qrTransferContent: 'PC-1',
    });
    expect(withQr.direction).toBe('OUT');
    const empty = toCashflowVoucherRow(
      base as unknown as CashflowVoucherGarage,
    );
    expect(empty.qrAccountNumber).toBeNull();
    expect(empty.qrBankBin).toBeNull();
  });
});

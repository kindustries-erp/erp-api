import * as ExcelJS from 'exceljs';

import { CASHFLOW_SHEET, buildCashflowSheet } from './cashflow-sheet.builder';
import type { LedgerVoucherRow } from './ledger-classifier';

const voucher = (over: Partial<LedgerVoucherRow>): LedgerVoucherRow => ({
  voucherCode: 'PT-1',
  transDate: '2026-11-05',
  type: 'RECEIPT',
  paymentStatus: null,
  paymentContent: '1. KH thanh toán',
  partnerName: 'Khách A',
  licensePlate: '51A-1',
  soChungTu: 'GR-1',
  paymentMethod: 'Tiền mặt',
  note: '',
  amount: 400,
  category: 'ACTUAL_IN',
  ...over,
});

describe('buildCashflowSheet', () => {
  it('ghi mỗi phiếu một dòng, tiền thu và chi ở cột riêng', () => {
    const wb = new ExcelJS.Workbook();
    buildCashflowSheet(wb, [
      voucher({}),
      voucher({
        voucherCode: 'PC-1',
        type: 'PAYMENT',
        category: 'ACTUAL_OUT',
        amount: 150,
      }),
    ]);
    const sheet = wb.getWorksheet(CASHFLOW_SHEET)!;
    const rows: string[] = [];
    sheet.eachRow((row) => rows.push(JSON.stringify(row.values)));
    expect(rows.find((r) => r.includes('PT-1'))).toContain('400');
    expect(rows.find((r) => r.includes('PC-1'))).toContain('150');
  });

  it('không có phiếu vẫn dựng sheet', () => {
    const wb = new ExcelJS.Workbook();
    buildCashflowSheet(wb, []);
    expect(wb.getWorksheet(CASHFLOW_SHEET)).toBeDefined();
  });
});

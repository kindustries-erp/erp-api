import type { Workbook } from 'exceljs';

import type { PeriodCasePnlRow } from '@/v2/modules/cases-garage/dto/period-report.types';

import { WORK_SHEETS } from '../helpers/reconciliation-garage-work-columns';
import type { WorkWorkbookData } from '../helpers/reconciliation-garage-work-sheets.helper';
import type {
  ReconciliationGarageCaseInfo,
  ReconciliationGarageVoucherRow,
} from '../helpers/reconciliation-garage.types';

/** Dữ liệu mẫu cho spec đối chiếu PDV. */
export const reconCase = (
  over: Partial<ReconciliationGarageCaseInfo> = {},
): ReconciliationGarageCaseInfo => ({
  id: 'c1',
  code: 'GR-PDV-001',
  accountKey: 'MAIN',
  branchId: 'b1',
  status: 'IN_PROGRESS',
  plate: '30A-1',
  customer: 'Anh A',
  caseDate: '2026-12-01',
  caseTotal: 1000,
  received: 300,
  outstanding: 700,
  ...over,
});

export const reconVoucher = (
  over: Partial<ReconciliationGarageVoucherRow> = {},
): ReconciliationGarageVoucherRow => ({
  caseId: 'c1',
  voucherId: 'v1',
  voucherCode: 'PT-001',
  voucherType: 'RECEIPT',
  transDate: '2026-12-02',
  payerType: 'KH',
  partnerName: 'Anh  A',
  amount: 300,
  paymentMethod: 'Tiền mặt',
  managementCode: null,
  paymentContent: '1. KH thanh toán',
  status: 'PAID',
  note: null,
  source: 'MANUAL',
  ...over,
});

/** Dòng "Chi tiết trong kỳ" của PDV c1. */
export const reconPnl = (
  over: Partial<PeriodCasePnlRow> = {},
): PeriodCasePnlRow =>
  ({
    caseId: 'c1',
    caseCode: 'GR-PDV-001',
    licensePlate: '30A-1',
    customerName: 'Anh A',
    customerGroup: '',
    classification: 'Khác',
    completedDate: '2026-12-10',
    serviceRevenue: 100,
    partsRevenue: 50,
    revenue: 150,
    partsCost: 40,
    otherCost: 0,
    commissionAmount: 0,
    cost: 40,
    grossProfit: 110,
    marginRate: 0.7333,
    branchName: 'CN1',
    ...over,
  }) as PeriodCasePnlRow;

/** Sáu sheet đối soát không có dữ liệu, cho spec chỉ quan tâm hai sheet cũ. */
export const reconEmptyWork = (): WorkWorkbookData => ({
  cases: [],
  rows: [],
  sources: {
    debts: [],
    vouchers: [],
    invoices: [],
    statements: [],
    cash: [],
    invoiceShares: [],
    invoiceLinks: [],
  },
  access: { invoices: true, bank: true, cash: true },
});

/** Biến file vừa xuất thành file của bản cũ (chỉ có Đối chiếu và Hóa đơn). */
export function dropWorkSheets(wb: Workbook): void {
  for (const name of Object.values(WORK_SHEETS)) {
    const ws = wb.getWorksheet(name);
    if (ws) wb.removeWorksheet(ws.id);
  }
}

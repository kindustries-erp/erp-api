import type {
  GarageReconCaseInfo,
  GarageReconVoucherRow,
} from '../helpers/garage-recon.types';

/** Dữ liệu mẫu cho spec đối chiếu PDV. */
export const reconCase = (
  over: Partial<GarageReconCaseInfo> = {},
): GarageReconCaseInfo => ({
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
  over: Partial<GarageReconVoucherRow> = {},
): GarageReconVoucherRow => ({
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

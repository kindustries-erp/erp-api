import type { GarageReconColumnKey } from './garage-recon-columns';

/** Thông tin khóa của một PDV trong file. */
export interface GarageReconCaseInfo {
  id: string;
  code: string;
  accountKey: string;
  branchId: string | null;
  status: string;
  plate: string;
  customer: string;
  caseDate: string;
  caseTotal: number;
  received: number;
  outstanding: number;
}

/** Phần tiền của một phiếu V2 cho một PDV, dạng phẳng để ghi file. */
export interface GarageReconVoucherRow {
  caseId: string;
  voucherId: string;
  voucherCode: string;
  voucherType: 'RECEIPT' | 'PAYMENT';
  transDate: string;
  payerType: 'KH' | 'BH' | null;
  partnerName: string | null;
  /** Phần tiền dành cho PDV này (phiếu chia nhiều PDV thì nhỏ hơn số tiền phiếu). */
  amount: number;
  paymentMethod: string | null;
  managementCode: string | null;
  paymentContent: string | null;
  status: string;
  note: string | null;
  source: string;
}

export type GarageReconEditableKey = Exclude<
  GarageReconColumnKey,
  | 'caseCode'
  | 'plate'
  | 'customer'
  | 'caseDate'
  | 'caseTotal'
  | 'received'
  | 'outstanding'
  | 'voucherCode'
  | 'rowKey'
>;

/** Giá trị các ô điền của một phiếu, đúng như ghi ra file. */
export type GarageReconTexts = Record<GarageReconEditableKey, string | number>;

export interface GarageReconSnapshotRow {
  key: number;
  caseId: string;
  voucherId: string | null;
  voucherCode: string | null;
  texts: GarageReconTexts | null;
}

/** Ảnh chụp của lô EXPORT. */
export interface GarageReconExportSnapshot {
  rows: GarageReconSnapshotRow[];
  cases: Record<string, GarageReconCaseInfo>;
}

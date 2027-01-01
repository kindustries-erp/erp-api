import type { ReconciliationGarageColumnKey } from './reconciliation-garage-columns';
import type { WorkSnapshot } from './reconciliation-garage-work.types';

/** Thông tin khóa của một PDV lúc lấy số liệu. */
export interface ReconciliationGarageCaseInfo {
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
export interface ReconciliationGarageVoucherRow {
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

export type ReconciliationGarageEditableKey = Exclude<
  ReconciliationGarageColumnKey,
  'caseCode' | 'voucherCode' | 'rowKey'
>;

/** Giá trị các ô điền của một phiếu, đúng như ghi ra file. */
export type ReconciliationGarageTexts = Record<
  ReconciliationGarageEditableKey,
  string | number
>;

export interface ReconciliationGarageSnapshotRow {
  key: number;
  caseId: string;
  voucherId: string | null;
  voucherCode: string | null;
  texts: ReconciliationGarageTexts | null;
}

/** Hóa đơn đang gắn với một PDV (bảng `case_invoice_links_garage`). */
export interface ReconciliationGarageInvoiceLinkRow {
  caseId: string;
  linkId: string;
  invoiceId: string;
  linkType: 'IN' | 'OUT';
  serialNo: string;
  invoiceNo: string;
  sellerTaxCode: string;
}

/** Ô của một dòng sheet Hóa đơn, đúng như ghi ra file. */
export interface ReconciliationGarageInvoiceTexts {
  direction: string;
  serialNo: string;
  invoiceNo: string;
  sellerTaxCode: string;
}

/** Dòng hóa đơn đã gắn, tải sẵn vào sheet Hóa đơn. */
export interface ReconciliationGarageInvoiceSnapshotRow {
  key: number;
  caseId: string;
  linkId: string;
  invoiceId: string;
  texts: ReconciliationGarageInvoiceTexts;
}

/** Ảnh chụp của lô EXPORT. `invoices` không có ở lô xuất trước khi có sheet Hóa đơn. */
export interface ReconciliationGarageExportSnapshot {
  rows: ReconciliationGarageSnapshotRow[];
  cases: Record<string, ReconciliationGarageCaseInfo>;
  invoices?: ReconciliationGarageInvoiceSnapshotRow[];
  /** Sheet Đối soát; không có ở lô xuất từ bản cũ. */
  work?: WorkSnapshot;
}

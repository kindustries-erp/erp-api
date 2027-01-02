import type { ReconDirection } from './reconciliation-finance.types';

/** Ô của dòng tiền sửa được trên web. Phân loại suy từ mục đích nên không nằm đây. */
export const FINANCE_WEB_FIELDS = [
  'partnerId',
  'purpose',
  'branchIds',
  'note',
] as const;
export type FinanceWebField = (typeof FINANCE_WEB_FIELDS)[number];

/** Ô của hóa đơn sửa được trên web. Tên khác ô của dòng tiền để một thay đổi tự cho biết nó sửa chứng từ nào. */
export const FINANCE_WEB_INVOICE_FIELDS = [
  'invoicePurpose',
  'invoiceNote',
] as const;
export type FinanceWebInvoiceField =
  (typeof FINANCE_WEB_INVOICE_FIELDS)[number];

export const isInvoiceField = (
  field: string | null,
): field is FinanceWebInvoiceField =>
  (FINANCE_WEB_INVOICE_FIELDS as readonly (string | null)[]).includes(field);

/**
 * Một mục đang điền. Khóa của LINK, FIELD và INVOICE trùng id thay đổi của engine so (`link:…`, `field:…`) nên ghi xong là bỏ
 * được đúng mục khỏi nháp. Hai sheet điền đọc chung danh sách này.
 */
export type FinanceWebDraftRow =
  | {
      id: string;
      kind: 'LINK';
      sourceId: string;
      invoiceId: string;
      /** Số muốn cấn; 0 = gỡ. */
      amount: number;
      note?: string | null;
    }
  | {
      id: string;
      kind: 'FIELD';
      sourceId: string;
      field: FinanceWebField;
      /** null = xóa trắng ô. Nhiều chi nhánh nối bằng dấu phẩy. */
      value: string | null;
    }
  | {
      id: string;
      kind: 'INVOICE';
      invoiceId: string;
      field: FinanceWebInvoiceField;
      /** Mục đích là id danh mục; null = xóa trắng ô. */
      value: string | null;
    }
  /** Ghi chú riêng của người đối soát, theo dòng tiền hoặc hóa đơn; không ghi vào hệ thống. */
  | { id: string; kind: 'MEMO'; text: string };

export interface FinanceWebSource {
  id: string;
  code: string;
  date: string;
  description: string;
  counterparty: string;
  direction: ReconDirection;
  amount: number;
  /** Tên tài khoản ngân hàng hoặc sổ quỹ. */
  account: string;
  partnerId: string | null;
  purpose: string | null;
  branchIds: string[];
  note: string | null;
  /** Khoản vay ngân hàng nhận ra từ nội dung: máy chủ không cho cấn hóa đơn. */
  loan: boolean;
}

export interface FinanceWebInvoice {
  id: string;
  code: string;
  invoiceNo: string;
  date: string;
  /** Chiều tiền: hóa đơn ra ứng với tiền thu (IN). */
  direction: ReconDirection;
  party: string;
  taxCode: string;
  partnerId: string | null;
  total: number;
  /** Số còn phải cấn theo hệ thống, sau điều chỉnh và mọi khoản đã cấn. */
  open: number;
  /** Đã cấn bằng dòng tiền không nằm trong phiên (nguồn khác, chi nhánh khác, ngoài kỳ). */
  elsewhere: number;
  /** Còn cấn thêm được (không phải hóa đơn điều chỉnh chờ ghép). */
  usable: boolean;
  /** Mục đích (id danh mục hóa đơn) và ghi chú của hóa đơn. */
  purposeId: string | null;
  note: string | null;
}

export interface FinanceWebPair {
  sourceId: string;
  invoiceId: string;
  amount: number;
  note: string | null;
  /** Phiếu dịch vụ tạo cặp này: chỉ sửa ở đối soát garage. */
  garage: { caseId: string; caseCode: string } | null;
}

export type FinanceWebReason = 'AMOUNT' | 'PARTNER' | 'NAME' | 'INVOICE_NO';

export interface FinanceWebSuggestion {
  sourceId: string;
  invoiceId: string;
  amount: number;
  reasons: FinanceWebReason[];
  /** Khớp tiền, có thêm dấu hiệu, không có ứng viên nào khác tương đương. */
  strong: boolean;
}

export interface FinanceWebOption {
  id: string;
  label: string;
}

export interface FinanceWebPurpose extends FinanceWebOption {
  directions: ReconDirection[];
  classification: string;
  /** Khoản không cần hóa đơn: không báo thiếu, không gợi ý. */
  noInvoice: boolean;
}

/** Số liệu lưu trong phiên. */
export interface FinanceWebData {
  at: string;
  documents: { from: string; to: string };
  sources: FinanceWebSource[];
  invoices: FinanceWebInvoice[];
  pairs: FinanceWebPair[];
  suggestions: FinanceWebSuggestion[];
  partners: FinanceWebOption[];
  branches: FinanceWebOption[];
}

export type FinanceWebSnapshot = { web: FinanceWebData };

export interface FinanceWebView extends FinanceWebData {
  id: string;
  version: number;
  sourceType: 'BANK' | 'CASH';
  dateFrom: string;
  dateTo: string;
  purposes: FinanceWebPurpose[];
  draft: FinanceWebDraftRow[];
  /** Mục nháp mà hệ thống đã đổi bên dưới, cần xem lại. */
  moved: string[];
}

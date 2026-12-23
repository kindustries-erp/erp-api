import type { SuggestedAccounting } from '@/v2/core/data/chart-of-accounts';
import type {
  CashflowVoucherStatus,
  CashflowVoucherType,
} from '@/v2/core/data/cashflow-vouchers';
import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';

/** Một dòng danh sách dòng tiền v2. Tiền là number; thời điểm là ISO; `transDate` là YYYY-MM-DD (giờ VN). */
export interface CashflowManagementRow {
  id: string;
  voucherCode: string;
  voucherType: CashflowVoucherType;
  status: CashflowVoucherStatus;
  sourceType: CashflowManagementSourceType;
  transDate: string;
  transactedAt: string;
  amount: number;
  /** Thu dương, chi âm. */
  signedAmount: number;
  creditAmount: number;
  debitAmount: number;
  balance: number | null;
  description: string | null;
  referenceNumber: string | null;
  seqNo: string | null;
  stt: number | null;
  bankAccountId: string | null;
  cashBookId: string | null;
  /** Tên tài khoản NH hoặc sổ quỹ (nạp theo trang). */
  accountName: string | null;
  /** Mã ngân hàng của tài khoản NH (nạp theo trang; null với sổ quỹ). */
  bankCode: string | null;
  /** Số tài khoản NH (nạp theo trang; null với sổ quỹ). */
  accountNumber: string | null;
  branchId: string | null;
  branchIds: string[];
  partnerId: string | null;
  partnerName: string | null;
  /** Tên trong danh mục đối tác theo `partnerId` (nạp theo trang). */
  partnerMasterName?: string | null;
  correspondentName: string | null;
  correspondentAccount: string | null;
  correspondentBank: string | null;
  categoryId: string | null;
  /** Có hóa đơn (true), không hóa đơn (false), chưa chọn (null). */
  hasInvoice: boolean | null;
  /** HAS / NONE / PENDING; null là chưa khai. */
  invoiceStatus: string | null;
  cashflowClassification: string | null;
  cashflowPurpose: string | null;
  paymentMethod: string | null;
  note: string | null;
  source: string;
  importBatchId: string | null;
  createdAt: string;
  /** Hóa đơn đã link của dòng (chỉ có ở list). */
  invoices?: CashflowRowInvoice[];
  /** Số chưa cấn vào hóa đơn (chỉ có ở list). */
  unnettedAmount?: number;
  netoffStatus?: CashflowNetoffStatus;
  /** Tài khoản gợi ý theo phân loại (list và detail); `null` = chưa có quy tắc. */
  suggestedAccounting?: SuggestedAccounting | null;
}

export type CashflowNetoffStatus = 'NONE' | 'PARTIAL' | 'FULL';

export interface CashflowRowInvoice {
  invoiceId: string;
  kind: LinkedInvoiceKind;
  invoiceNo: string | null;
  serialNo: string | null;
}

/** Nguồn link hóa đơn: link tra cứu v2 hoặc cấn trừ V1 (chỉ đọc). */
export type LinkedInvoiceKind = 'LINK' | 'NET_OFF';

export interface LinkedInvoiceRow {
  invoiceId: string;
  kind: LinkedInvoiceKind;
  invoiceNo: string | null;
  serialNo: string | null;
  invoiceDate: string | null;
  direction: string | null;
  partnerName: string | null;
  totalAmount: number;
  /** Số tiền cấn trừ (chỉ có với NET_OFF). */
  netOffAmount: number | null;
  linkId: string | null;
  note: string | null;
}

export interface LinkedGarageVoucherRow {
  id: string;
  voucherCode: string;
  voucherType: CashflowVoucherType;
  status: CashflowVoucherStatus;
  transDate: string;
  amount: number;
  licensePlate: string | null;
  partnerName: string | null;
}

export interface CashflowManagementDetail extends CashflowManagementRow {
  linkedInvoices: LinkedInvoiceRow[];
  linkedGarageVouchers: LinkedGarageVoucherRow[];
}

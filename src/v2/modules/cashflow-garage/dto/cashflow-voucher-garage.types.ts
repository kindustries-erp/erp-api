import type {
  CreateCashflowVoucherInput,
  UpdateCashflowVoucherInput,
} from '@/v2/core/data/cashflow-vouchers';

import type { VoucherDebtLine } from '../helpers/voucher-debt-lines.rules';

/** Dữ liệu tạo phiếu thu chi garage: trường đa ngành của lõi + trường riêng garage. */
export interface CreateGarageCashflowVoucherInput extends CreateCashflowVoucherInput {
  /** Đơn vị KGara (chỉ phiếu gắn vụ việc KGara); null với phiếu nhập ở ERP. */
  branchExternalId?: string | null;
  caseId?: string | null;
  licensePlate?: string | null;
  paymentContent?: string | null;
  /** Lý do của phần tiền không thuộc khoản nợ nào. */
  otherNote?: string | null;
  /** KH hoặc BH; mặc định KH. */
  payerType?: string;
}

/** Trường phiếu garage được sửa (không đổi đơn vị KGara sau khi tạo). */
export type UpdateGarageCashflowVoucherInput = Omit<
  UpdateCashflowVoucherInput<CreateGarageCashflowVoucherInput>,
  'branchExternalId'
>;

/** Một dòng phiếu thu chi trả ra API (không lộ entity). Tiền là number. */
/** Một dòng cấn trừ của phiếu (chỉ có ở `GET :id`). */
export interface CashflowVoucherCaseSplitRow {
  id: string;
  caseId: string;
  caseCode: string | null;
  licensePlate: string | null;
  /** Phần trừ công nợ. */
  amount: number;
  /** Tiền khác của phiếu DV này, không trừ công nợ. */
  otherAmount: number;
  otherNote: string | null;
  /** Doanh thu phiếu DV (tổng tiền có thuế), để chia theo tỷ trọng. */
  revenue: number;
  /** Còn phải thu (KH + BH) hiện tại của phiếu DV. */
  receivableBalance: number;
  /** Còn phải trả NCC hiện tại của phiếu DV. */
  payableBalance: number;
  /** Khoản nợ người dùng đã chọn; null = hệ thống tự chia. */
  debtLines: VoucherDebtLine[] | null;
  /** Phiếu DV có hóa đơn thuế hoặc khách muốn xuất hóa đơn. */
  hasInvoice: boolean;
}

/** Một khoản phải thu, phải trả của phiếu DV để chọn khi lập phiếu (`GET vouchers/case-debt-lines`). */
export interface VoucherCaseDebtLineRow {
  debtId: string;
  direction: 'RECEIVABLE' | 'PAYABLE';
  partyType: string;
  partyKey: string;
  partyCode: string;
  partyName: string | null;
  originalAmount: number;
  /** Đã trừ bởi các phiếu khác. */
  settledAmount: number;
  /** Còn nợ khi chưa tính phiếu đang sửa. */
  balance: number;
  /** Phần phiếu đang sửa đã trừ vào khoản này. */
  voucherAmount: number;
}

export interface CashflowVoucherGarageRow {
  id: string;
  branchExternalId: string | null;
  voucherCode: string;
  /** Nhãn loại phiếu; chiều tiền đọc ở `direction`. */
  voucherType: 'RECEIPT' | 'PAYMENT';
  /** Chiều tiền: thu vào hoặc chi ra. */
  direction: 'IN' | 'OUT';
  status: string;
  transDate: string;
  amount: number;
  caseId: string | null;
  caseCode: string | null;
  licensePlate: string | null;
  paymentMethod: string | null;
  paymentContent: string | null;
  partnerName: string | null;
  payerType: string;
  note: string | null;
  /** Lý do của phần tiền Khác (không trừ công nợ). */
  otherNote: string | null;
  source: string;
  createdBy: string | null;
  isAutoExpected: boolean;
  /** Dòng tiền V2 (sao kê/sổ quỹ) đang gắn làm bằng chứng tiền; null = chưa gắn. */
  cashflowManagementId: string | null;
  /** Đơn mua Garage mà phiếu chi này thanh toán; null = không gắn đơn mua. */
  procurementOrderId: string | null;
  createdAt: string;
  /** Thông tin chuyển khoản dựng VietQR (null khi chưa nhập). */
  qrCompanyAccountId: string | null;
  qrBankBin: string | null;
  qrBankCode: string | null;
  qrAccountNumber: string | null;
  qrAccountName: string | null;
  qrTransferContent: string | null;
  /** Mã cảnh báo nghi nhập sai (`SUSPECT_VOUCHER_*`), tính lúc đọc theo mọi phiếu của cùng phiếu DV. */
  warnings: string[];
  /** Chỉ có ở `GET :id`: phiếu cấn vào nhiều phiếu DV; rỗng khi không chia. */
  caseSplits?: CashflowVoucherCaseSplitRow[];
  /** Chỉ có khi lọc danh sách theo `caseId`: phần của riêng phiếu DV đó trong phiếu. */
  caseShare?: CashflowVoucherCaseShareRow;
}

/** Phần tiền của một phiếu thu chi dành cho một phiếu DV. */
export interface CashflowVoucherCaseShareRow {
  amount: number;
  otherAmount: number;
  otherNote: string | null;
}

/** Số tổng của kỳ lọc (phiếu đã hủy không tính). */
export interface CashflowDashboardGarage {
  receiptPaid: number;
  paymentPaid: number;
  netPaid: number;
  receiptExpected: number;
  paymentExpected: number;
  voucherCount: number;
}

/** Tiền vào, tiền ra của một tháng theo ngày thu chi (chỉ phiếu `PAID`). */
export interface CashflowMonthFlowGarage {
  /** `YYYY-MM` */
  month: string;
  cashIn: number;
  cashOut: number;
}

export interface CashflowDuplicateItem {
  id: string;
  voucherCode: string;
  voucherType: string;
  amount: number;
  transDate: string;
  licensePlate: string | null;
  caseCode: string | null;
  partnerName: string | null;
}

export interface CashflowDuplicateGroup {
  items: CashflowDuplicateItem[];
  total: number;
}

export interface CashflowDuplicateResult {
  nearbyDate: CashflowDuplicateGroup;
  sameCase: CashflowDuplicateGroup;
  samePlate: CashflowDuplicateGroup;
}

/** Một phân bổ của phiếu vào sổ nợ garage (tab "Trừ công nợ"). Dòng đảo và dòng bị đảo đều trả về. */
export interface CashflowVoucherAllocationRow {
  id: string;
  debtId: string;
  caseId: string | null;
  caseCode: string | null;
  licensePlate: string | null;
  direction: 'RECEIVABLE' | 'PAYABLE';
  partyType: string;
  partyCode: string;
  partyName: string | null;
  payerType: string;
  amount: number;
  transDate: string | null;
  reversedAt: string | null;
  reversalOfId: string | null;
  origin: string;
  createdAt: string;
}

import type {
  CreateCashflowVoucherInput,
  UpdateCashflowVoucherInput,
} from '@/v2/core/data/cashflow-vouchers';

/** Dữ liệu tạo phiếu thu chi garage: trường đa ngành của lõi + trường riêng garage. */
export interface CreateGarageCashflowVoucherInput extends CreateCashflowVoucherInput {
  /** Đơn vị KGara (chỉ phiếu gắn vụ việc KGara); null với phiếu nhập ở ERP. */
  branchExternalId?: string | null;
  caseId?: string | null;
  licensePlate?: string | null;
  paymentContent?: string | null;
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
  amount: number;
  /** Doanh thu phiếu DV (tổng tiền có thuế), để chia theo tỷ trọng. */
  revenue: number;
  /** Còn phải thu (KH + BH) hiện tại của phiếu DV. */
  receivableBalance: number;
  /** Còn phải trả NCC hiện tại của phiếu DV. */
  payableBalance: number;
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

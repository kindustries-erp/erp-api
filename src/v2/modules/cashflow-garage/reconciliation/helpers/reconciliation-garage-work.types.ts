/** Nhóm hạng mục trên sheet Đối soát, mỗi nhóm một nhãn cố định. */
export type WorkCategory = 'CUSTOMER' | 'INSURER' | 'SUPPLIER' | 'COMMISSION';

export const WORK_CATEGORY_LABELS: Record<WorkCategory, string> = {
  CUSTOMER: 'Thu khách hàng',
  INSURER: 'Thu bảo hiểm',
  SUPPLIER: 'Chi nhà cung cấp',
  COMMISSION: 'Chi hoa hồng',
};

export const isReceivableCategory = (category: WorkCategory) =>
  category === 'CUSTOMER' || category === 'INSURER';

/** Vật tư kho và phần chưa ghi tên NCC: hóa đơn theo dõi ở đơn mua, không đòi ở phiếu dịch vụ. */
export const WORK_STOCK_LABELS = [
  'Vật tư xuất kho',
  'Nhà cung cấp chưa rõ',
] as const;

/** Chứng từ người đối soát được xem. */
export interface WorkAccess {
  invoices: boolean;
  bank: boolean;
  cash: boolean;
}

/** Một khoản công nợ còn hiệu lực của phiếu dịch vụ, tức một hạng mục. */
export interface WorkDebt {
  id: string;
  caseId: string;
  category: WorkCategory;
  partyType: string;
  partyKey: string;
  /** Tên hiện ở cột Đối tượng; không trùng nhau trong cùng phiếu và hạng mục. */
  party: string;
  amount: number;
  outstanding: number;
}

export interface WorkVoucher {
  id: string;
  code: string;
  date: string;
  type: 'RECEIPT' | 'PAYMENT';
  status: string;
  payerType: 'KH' | 'BH' | null;
  party: string;
  content: string;
  method: string;
  amount: number;
  /** Các phiếu dịch vụ của phiếu thu chi. */
  caseIds: string[];
  statementCode: string | null;
}

export type WorkInvoiceState =
  | 'Hợp lệ'
  | 'Đã điều chỉnh'
  | 'Chưa ghép điều chỉnh'
  | 'Đã ghép điều chỉnh'
  | 'Bị thay thế'
  | 'Đã hủy';

/** Tình trạng làm hóa đơn không được tính tiền. */
export const WORK_DEAD_INVOICE_STATES: readonly WorkInvoiceState[] = [
  'Đã ghép điều chỉnh',
  'Bị thay thế',
  'Đã hủy',
];

export interface WorkInvoice {
  id: string;
  code: string;
  direction: 'IN' | 'OUT';
  date: string;
  party: string;
  taxCode: string;
  preTax: number;
  vatRate: number;
  vat: number;
  /** Tổng các hóa đơn điều chỉnh đã ghép, có dấu. */
  adjustment: number;
  state: WorkInvoiceState;
}

export interface WorkStatement {
  id: string;
  code: string;
  date: string;
  source: 'BANK' | 'CASH';
  party: string;
  content: string;
  inflow: number;
  outflow: number;
  internal: boolean;
}

/** Tiền một phiếu thu chi trả cho một khoản. */
export interface WorkCashShare {
  debtId: string;
  voucherId: string;
  amount: number;
}

/** Hóa đơn cấn vào một khoản. */
export interface WorkInvoiceShare {
  debtId: string;
  invoiceId: string;
  amount: number;
}

/** Hóa đơn gắn vào phiếu dịch vụ. */
export interface WorkInvoiceLink {
  caseId: string;
  invoiceId: string;
}

/** Phần chứng từ đã dùng ở phiếu dịch vụ ngoài phạm vi đang đối soát. */
export interface WorkOutsideUse {
  amount: number;
  /** Mã phiếu dịch vụ (hoặc số hóa đơn, mã phiếu thu chi khi không thuộc phiếu dịch vụ nào). */
  cases: string[];
}

export interface WorkSources {
  debts: WorkDebt[];
  vouchers: WorkVoucher[];
  invoices: WorkInvoice[];
  statements: WorkStatement[];
  cash: WorkCashShare[];
  invoiceShares: WorkInvoiceShare[];
  invoiceLinks: WorkInvoiceLink[];
  /** Mã chứng từ → phần đã dùng ngoài phạm vi; không có là không xét. */
  outside?: Record<'statement' | 'invoice', Map<string, WorkOutsideUse>>;
}

/** Thông tin một phiếu dịch vụ cho sheet Thông tin phiếu. */
export interface WorkCase {
  id: string;
  /** Mã ghi trong file; hai tài khoản trùng mã thì có thêm tên tài khoản. */
  code: string;
  plate: string;
  customer: string;
  insurer: string;
  chassis: string;
  model: string;
  classification: string;
  caseDate: string;
  completedDate: string | null;
  status: string;
  issuesInvoice: boolean;
  agingDays: number | null;
  service: number;
  parts: number;
  vat: number;
  total: number;
  cost: number;
  branch: string;
}

/** Một hàng của sheet Đối soát trước khi có công thức. */
export interface WorkRow {
  caseId: string;
  caseCode: string;
  category: WorkCategory;
  party: string;
  /** Chỉ có ở hàng đầu của hạng mục. */
  amount: number | null;
  debtId: string | null;
  voucherId: string | null;
  voucherCode: string | null;
  /** Phần của phiếu thu chi dành cho hạng mục này; null là cả phiếu. */
  voucherShare: number | null;
  statementCode: string | null;
  invoiceId: string | null;
  invoiceCode: string | null;
  /** Phần của hóa đơn dành cho hạng mục này; null là tới khi đủ. */
  invoiceShare: number | null;
  note: string;
}

/** Hàng đã ghi ra file, lưu trong lô để so khi tải lên. */
export type WorkSnapshotRow = Omit<WorkRow, 'voucherShare' | 'invoiceShare'> & {
  key: number;
};

export interface WorkSnapshot {
  rows: WorkSnapshotRow[];
  debts: WorkDebt[];
  /** Mã phiếu ghi trong file → id phiếu. */
  caseCodes: Record<string, string>;
  access: WorkAccess;
}

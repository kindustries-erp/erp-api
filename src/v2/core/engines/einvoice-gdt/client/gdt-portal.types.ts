/** Chiều hóa đơn theo góc nhìn doanh nghiệp: IN = mua vào, OUT = bán ra. */
export type GdtDirection = 'IN' | 'OUT';

/** Phiên đăng nhập Cổng: bearer token và cookie đi kèm. */
export interface GdtSession {
  token: string;
  cookies?: string;
}

/** Cổng lấy phiên mới khi token hết hạn giữa chừng. Trả null khi không đăng nhập lại được. */
export interface GdtSessionPort {
  relogin(): Promise<GdtSession | null>;
}

/** Khóa để gọi các API theo từng hóa đơn (chi tiết, hóa đơn gốc, XML). */
export interface GdtInvoiceRef {
  invoiceNo: string;
  serialNo: string | null;
  sellerTaxCode: string | null;
  taxInvoiceType: string | null;
  taxInvoiceStatus?: number | null;
}

/** Một dòng thô trong danh sách của Cổng, thêm `__taxInvoiceType` theo đường truy vấn. */
export type GdtRawListItem = Record<string, any> & {
  __taxInvoiceType: 'STANDARD' | 'CASH_REGISTER';
};

export interface GdtListParams {
  direction: GdtDirection;
  dateFrom: string;
  dateTo: string;
  windowDays: number;
  session: GdtSession;
  onProgress?: (info: { pagesFetched: number; windowLabel: string }) => void;
}

export interface GdtListResult {
  rawItems: GdtRawListItem[];
  totalFromPortal: number;
  pagesFetched: number;
  succeededRequests: number;
  /** Phần không lấy được (đường, cửa sổ ngày, lý do). */
  failedSegments: string[];
  /** Số lần phải chia đôi cửa sổ ngày. */
  truncatedWindows: number;
  /** Phiên dùng ở cuối lượt (có thể đã đăng nhập lại). */
  session: GdtSession;
}

export interface GdtRelativeInvoice {
  shdgoc: string;
  khhdgoc: string | null;
  khmshdgoc?: number | null;
  lhdgoc?: number | null;
  nbmst?: string | null;
}

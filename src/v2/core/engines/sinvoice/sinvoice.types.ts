/**
 * Kiểu dữ liệu Viettel SInvoice theo tài liệu webservice v2.46 (TT78). Chỉ khai báo các trường ERP dùng.
 */

/**
 * Xác thực bằng API key do CNTT Viettel cấp cho đơn vị: header `APP-KID`, `X-KID` (tài khoản), `X-API-KEY`.
 * Chỉ truyền khi tài khoản chưa có mật khẩu; client thấy có key thì dùng key thay Basic Auth.
 */
export interface SinvoiceApiKey {
  appKid: string;
  kid: string;
  key: string;
}

/** Thông tin đăng nhập và bộ mẫu/ký hiệu dùng chung. `supplierTaxCode` chính là tài khoản đăng nhập. */
export interface SinvoiceCredentials {
  apiUrl: string;
  username: string;
  /** Basic Auth; bỏ trống khi dùng `apiKey`. */
  password: string | null;
  apiKey?: SinvoiceApiKey | null;
  supplierTaxCode: string;
  templateCode: string;
  invoiceSeries: string;
  invoiceType: string;
}

/** Dòng hàng đã có số tiền cuối (đồng), dùng để dựng `itemInfo`. */
export interface SinvoiceLineInput {
  itemCode: string | null;
  itemName: string;
  unitName: string | null;
  quantity: number;
  /** Thành tiền trước thuế (đã trừ chiết khấu), số nguyên đồng. */
  amountBeforeTax: number;
  /** Thành tiền có thuế, số nguyên đồng. */
  amountWithTax: number;
  /** Thuế suất %, null = không chịu thuế (gửi -2). */
  taxRate: number | null;
}

export interface SinvoiceBuyerInput {
  /** Tên người mua (cá nhân). */
  buyerName: string | null;
  /** Tên đơn vị, bắt buộc khi có MST. */
  buyerLegalName: string | null;
  buyerTaxCode: string | null;
  buyerAddressLine: string | null;
  buyerEmail: string | null;
  buyerPhoneNumber: string | null;
  /** CCCD (loại giấy tờ 1). */
  buyerIdNo: string | null;
  buyerCode: string | null;
}

export interface SinvoiceDraftInput {
  transactionUuid: string;
  buyer: SinvoiceBuyerInput;
  /** Dòng ghi chú đầu bảng hàng (tính chất 2: không STT, không cộng tiền). */
  noteLine: string | null;
  lines: SinvoiceLineInput[];
  /** Dòng giảm trừ cuối bảng (tính chất 3: không STT, trừ khỏi tổng); số tiền là số dương. */
  discountLine: SinvoiceLineInput | null;
}

/** Dòng ghi chú chỉ có tên. */
export interface SinvoiceNoteItem {
  lineNumber: number;
  selection: 2;
  itemName: string;
}

export interface SinvoiceItemInfo {
  lineNumber: number;
  /** 1 = hàng hóa/dịch vụ, 3 = chiết khấu (kèm `isIncreaseItem: false`). */
  selection: 1 | 3;
  itemCode?: string;
  itemName: string;
  unitName?: string;
  quantity: number;
  unitPrice: number;
  itemTotalAmountWithoutTax: number;
  taxPercentage: number;
  taxAmount: number;
  itemTotalAmountWithTax: number;
  discount: 0;
  isIncreaseItem?: false;
}

export interface SinvoiceTaxBreakdown {
  taxPercentage: number;
  taxableAmount: number;
  taxAmount: number;
}

export interface SinvoiceInvoicePayload {
  generalInvoiceInfo: Record<string, unknown>;
  buyerInfo: Record<string, unknown>;
  payments: Array<{ paymentMethodName: string }>;
  itemInfo: Array<SinvoiceItemInfo | SinvoiceNoteItem>;
  taxBreakdowns: SinvoiceTaxBreakdown[];
  summarizeInfo: {
    totalAmountWithoutTax: number;
    totalTaxAmount: number;
    totalAmountWithTax: number;
    totalAmountAfterDiscount: number;
    /** Tiền trước thuế của dòng giảm trừ. */
    discountAmount: number;
  };
}

/** Một dòng kết quả `searchInvoiceByTransactionUuid`. */
export interface SinvoiceLookupItem {
  supplierTaxCode: string | null;
  invoiceNo: string | null;
  reservationCode: string | null;
  issueDate: number | null;
  status: string | null;
  codeOfTax?: string | null;
}

/** Các trường ERP dùng trong một dòng kết quả `getInvoices`. */
export interface SinvoiceListItem {
  /** Id nội bộ của SInvoice, dùng trong link mở hóa đơn trên web. */
  invoiceId: number | null;
  transactionUuid: string | null;
}

export interface SinvoicePdfFile {
  fileName: string;
  /** Nội dung PDF dạng base64. */
  base64: string;
}

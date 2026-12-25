import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Chi nhánh đã map cho response hóa đơn (lấy từ `branches_management`). */
export class InvoiceBranchDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  code!: string;

  @ApiProperty()
  name!: string;
}

/** Một dòng hàng hóa trả ra API. */
export class BaseInvoiceLineResponseDto {
  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData!: Record<string, unknown>;

  @ApiProperty()
  id!: string;

  /** Thứ tự dòng trên hóa đơn gốc, từ 1. */
  @ApiPropertyOptional()
  lineNo?: number;

  @ApiProperty()
  invoiceSubcategory!: string;

  @ApiPropertyOptional()
  description?: string;

  @ApiPropertyOptional()
  unit?: string;

  @ApiPropertyOptional()
  itemCode?: string;

  @ApiPropertyOptional()
  quantity?: number;

  @ApiPropertyOptional()
  unitPrice?: number;

  @ApiProperty()
  preVatAmount!: number;

  @ApiPropertyOptional()
  vatRate?: number;

  @ApiProperty()
  vatAmount!: number;

  @ApiProperty()
  discountAmount!: number;

  @ApiProperty()
  totalAmount!: number;

  /** Trường không có trong hóa đơn gốc, do hệ thống tính: màn hình cần cảnh báo. */
  @ApiProperty({
    type: [String],
    enum: ['unitPrice', 'vatAmount', 'totalAmount'],
  })
  computedFields!: string[];

  /** Tính chất dòng: GOODS, PROMOTION, DISCOUNT, NOTE, TRANSPORT. Không rõ thì bỏ trống. */
  @ApiPropertyOptional()
  lineKind?: string;

  /** Thuế suất dạng chữ của hóa đơn gốc, ví dụ KCT, KKKNT. */
  @ApiPropertyOptional()
  vatRateLabel?: string;
}

/** Hình dạng dữ liệu trả ra API. Không trả entity trực tiếp. */
export class BaseInvoiceResponseDto {
  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData!: Record<string, unknown>;

  @ApiProperty()
  id!: string;

  @ApiProperty()
  invoiceNo!: string;

  @ApiPropertyOptional()
  invoiceNoNormalized?: string;

  @ApiPropertyOptional()
  serialNo?: string;

  @ApiProperty()
  invoiceDate!: string;

  @ApiProperty()
  direction!: string;

  @ApiPropertyOptional()
  status?: string;

  @ApiPropertyOptional()
  taxInvoiceStatus?: number;

  @ApiPropertyOptional()
  taxProcessStatus?: number;

  @ApiPropertyOptional()
  sellerName?: string;

  @ApiPropertyOptional()
  sellerTaxCode?: string;

  @ApiPropertyOptional()
  sellerAddress?: string;

  @ApiPropertyOptional()
  sellerBank?: string;

  @ApiPropertyOptional()
  buyerName?: string;

  @ApiPropertyOptional()
  buyerPersonalName?: string;

  @ApiPropertyOptional()
  buyerTaxCode?: string;

  @ApiPropertyOptional()
  buyerCccd?: string;

  @ApiPropertyOptional()
  buyerAddress?: string;

  @ApiPropertyOptional()
  description?: string;

  @ApiPropertyOptional()
  invoiceType?: string;

  @ApiPropertyOptional()
  invoiceCategory?: string;

  @ApiPropertyOptional()
  preVatAmount?: number;

  @ApiPropertyOptional()
  vatRate?: number;

  @ApiPropertyOptional()
  vatAmount?: number;

  @ApiPropertyOptional()
  discountAmount?: number;

  @ApiPropertyOptional()
  totalAmount?: number;

  /** Tiền hàng trước chiết khấu = trước thuế + chiết khấu. */
  @ApiPropertyOptional()
  grossAmount?: number;

  /** `false` khi hóa đơn bị thay thế hoặc bị hủy: không cộng vào tổng. */
  @ApiPropertyOptional()
  isCounted?: boolean;

  /** Tổng có dấu của các hóa đơn điều chỉnh đã ghép. Các số công nợ chỉ có ở list và detail. */
  @ApiPropertyOptional()
  adjustmentAmount?: number;

  /** Số hóa đơn điều chỉnh đã ghép. */
  @ApiPropertyOptional()
  adjustmentCount?: number;

  /** Tổng sau điều chỉnh; 0 nếu đã tính vào hóa đơn gốc hoặc hết hiệu lực. */
  @ApiPropertyOptional()
  effectiveAmount?: number;

  /** Đã thu hoặc đã chi (cấn trừ dòng tiền còn hiệu lực). */
  @ApiPropertyOptional()
  netOffAmount?: number;

  /** Sau điều chỉnh trừ đã thu/chi; âm chỉ khi là hóa đơn giảm chưa ghép. */
  @ApiPropertyOptional()
  remainingAmount?: number;

  /** Phần đã thu/chi vượt giá trị sau điều chỉnh. */
  @ApiPropertyOptional()
  overpaidAmount?: number;

  /** Chỉ có trong danh sách (`GET /`), số file đính kèm chưa xóa (từ `file_attachments`). */
  @ApiPropertyOptional()
  attachmentCount?: number;

  @ApiPropertyOptional({
    enum: ['AVAILABLE', 'FAILED', 'MISSING'],
    description: 'Trạng thái PDF theo file thật (chỉ có ở danh sách)',
  })
  pdfStatus?: 'AVAILABLE' | 'FAILED' | 'MISSING';

  @ApiPropertyOptional()
  purchaseOrderId?: string;

  @ApiPropertyOptional()
  salesOrderId?: string;

  @ApiPropertyOptional()
  paymentDocumentNos?: string;

  @ApiPropertyOptional()
  notes?: string;

  @ApiPropertyOptional()
  settlementOrder?: string;

  @ApiPropertyOptional()
  licensePlate?: string;

  @ApiPropertyOptional()
  relatedInvoiceNo?: string;

  @ApiPropertyOptional()
  relatedSerialNo?: string;

  @ApiProperty({ type: [String] })
  branchIds!: string[];

  @ApiPropertyOptional({ type: [InvoiceBranchDto] })
  branches?: InvoiceBranchDto[];

  @ApiPropertyOptional()
  categoryId?: string;

  @ApiProperty()
  isValid!: boolean;

  @ApiProperty()
  postingStatus!: string;

  @ApiPropertyOptional()
  createdBy?: string;

  @ApiPropertyOptional()
  pdfFileKey?: string;

  @ApiPropertyOptional()
  xmlFileKey?: string;

  @ApiPropertyOptional({
    description: 'Nguồn PDF gốc: provider_original, manual_upload, failed',
  })
  pdfSource?: string;

  @ApiPropertyOptional()
  pdfError?: string;

  @ApiPropertyOptional()
  providerCode?: string;

  @ApiPropertyOptional()
  lookupUrl?: string;

  @ApiPropertyOptional()
  lookupCode?: string;

  @ApiPropertyOptional({ type: Object })
  effectiveData?: Record<string, unknown>;

  /** Chỉ có ở `GET :id`, không có trong danh sách. */
  @ApiPropertyOptional({ type: [BaseInvoiceLineResponseDto] })
  items?: BaseInvoiceLineResponseDto[];

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

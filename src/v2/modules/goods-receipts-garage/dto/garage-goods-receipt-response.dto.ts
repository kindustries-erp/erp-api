import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  BaseGoodsReceiptLineResponseDto,
  BaseGoodsReceiptResponseDto,
} from '@/v2/core/data/goods-receipts/dto/base-goods-receipt-response.dto';
import {
  RECEIPT_INVOICE_STATUSES,
  type ReceiptInvoiceStatus,
} from '@/v2/modules/goods-receipt-invoices-garage/helpers/receipt-invoice-status';

export class ReceiptMatchedInvoiceDto {
  @ApiProperty({ description: 'Id của cặp khớp, dùng để gỡ' }) id: string;
  @ApiProperty() invoiceId: string;
  @ApiProperty() invoiceNo: string;
  @ApiProperty({ example: '2026-12-25' }) invoiceDate: string;
  @ApiPropertyOptional({ nullable: true, type: String }) sellerName:
    | string
    | null;
  @ApiProperty() qty: number;
  @ApiProperty({ description: 'Đơn giá trước thuế trên hóa đơn' })
  unitPrice: number;
  @ApiProperty({ enum: ['AUTO', 'MANUAL'] }) matchedBy: string;
}

export class GarageGoodsReceiptLineResponseDto extends BaseGoodsReceiptLineResponseDto {
  @ApiPropertyOptional()
  procurementOrderLineId?: string;

  @ApiProperty({
    description:
      '`false`: khai không có hóa đơn từ lúc nhập. Còn lại xem `invoiceStatus`',
  })
  hasInvoice: boolean;

  @ApiPropertyOptional({ enum: RECEIPT_INVOICE_STATUSES })
  invoiceStatus?: ReceiptInvoiceStatus;

  @ApiPropertyOptional({
    description: 'Số đã có hóa đơn, gồm cả phần hóa đơn thay thế đang bù',
  })
  matchedQty?: number;

  @ApiPropertyOptional({ description: 'Số đã chốt không có hóa đơn' })
  noInvoiceQty?: number;

  @ApiPropertyOptional({ type: [ReceiptMatchedInvoiceDto] })
  matchedInvoices?: ReceiptMatchedInvoiceDto[];
}

export class GarageGoodsReceiptResponseDto extends BaseGoodsReceiptResponseDto {
  @ApiPropertyOptional()
  paymentStatus?: string;

  @ApiPropertyOptional({
    enum: RECEIPT_INVOICE_STATUSES,
    nullable: true,
    description: 'Còn dòng chờ hóa đơn thì cả phiếu là `PENDING`',
  })
  invoiceStatus?: ReceiptInvoiceStatus | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  warehouseId?: string | null;

  @ApiPropertyOptional()
  garageProcurementOrderId?: string;

  @ApiPropertyOptional({ description: 'Số đơn mua nguồn' })
  garageProcurementOrderNo?: string;

  @ApiPropertyOptional({ description: 'Tổng tiền của đơn mua nguồn' })
  orderTotalAmount?: number;

  @ApiPropertyOptional({
    description: 'Tiền hàng đặt trên đơn mua, không gồm dịch vụ và chi phí',
  })
  orderGoodsAmount?: number;

  @ApiPropertyOptional({
    description:
      'Tiền hàng đã nhập kho theo đơn mua, gồm cả phiếu này nếu đã nhập',
  })
  orderReceivedAmount?: number;

  @ApiPropertyOptional({
    description:
      'Đơn mua đã chọn nhà cung cấp từ danh mục, phiếu không chọn lại',
  })
  orderSupplierPicked?: boolean;

  @ApiPropertyOptional({
    description:
      'Phiếu đã nhập kho còn hoàn nhập được (hàng chưa xuất/điều chỉnh)',
  })
  reversible?: boolean;

  @ApiPropertyOptional({ description: 'Lý do không hoàn nhập được' })
  reverseBlockedReason?: string;

  @ApiPropertyOptional({ type: [GarageGoodsReceiptLineResponseDto] })
  declare lines?: GarageGoodsReceiptLineResponseDto[];
}

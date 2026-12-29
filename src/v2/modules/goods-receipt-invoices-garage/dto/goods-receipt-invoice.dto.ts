import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LINES = 100;

export class QueryPendingReceiptLinesDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number;

  @ApiPropertyOptional({
    description: 'Tìm theo số phiếu, nhà cung cấp, mã hàng, tên hàng',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @Matches(DATE_ONLY)
  dateFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(DATE_ONLY)
  dateTo?: string;
}

export class QueryReceiptInvoiceCandidatesDto {
  @ApiPropertyOptional({
    description: 'Dòng hóa đơn (`finance_invoice_items.id`): tìm phiếu nhập',
  })
  @IsOptional()
  @IsUUID()
  invoiceItemId?: string;

  @ApiPropertyOptional({
    description: 'Dòng phiếu nhập: tìm dòng hóa đơn. Gửi đúng một trong hai',
  })
  @IsOptional()
  @IsUUID()
  receiptLineId?: string;
}

export class ReceiptInvoiceMatchItemDto {
  @ApiProperty({ description: 'Liên kết dòng hóa đơn (`linkId` của gợi ý)' })
  @IsUUID()
  linkId: string;

  @ApiProperty({ description: 'Dòng phiếu nhập' })
  @IsUUID()
  receiptLineId: string;

  @ApiProperty({ description: 'Số lượng khớp; gửi lại cặp đã có thì thay số' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  qty: number;
}

export class CreateReceiptInvoiceMatchesDto {
  @ApiProperty({ type: [ReceiptInvoiceMatchItemDto], maxItems: MAX_LINES })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => ReceiptInvoiceMatchItemDto)
  items: ReceiptInvoiceMatchItemDto[];
}

export class ReceiptNoInvoiceDto {
  @ApiProperty({
    type: [String],
    maxItems: MAX_LINES,
    description: 'Các dòng phiếu nhập cần chốt hoặc bỏ chốt',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LINES)
  @IsUUID(undefined, { each: true })
  receiptLineIds: string[];
}

export class PendingReceiptLineDto {
  @ApiProperty() lineId: string;
  @ApiProperty() receiptId: string;
  @ApiProperty() receiptNo: string;
  @ApiProperty({ example: '2026-12-25' }) receiptDate: string;
  @ApiPropertyOptional({ nullable: true, type: String }) supplierName:
    | string
    | null;
  @ApiPropertyOptional({ nullable: true, type: String }) branchName:
    | string
    | null;
  @ApiPropertyOptional({ nullable: true, type: String }) orderNo: string | null;
  @ApiProperty() itemCode: string;
  @ApiProperty() itemName: string;
  @ApiPropertyOptional({ nullable: true, type: String }) unit: string | null;
  @ApiProperty() qty: number;
  @ApiProperty({ description: 'Số chưa có hóa đơn' }) openQty: number;
  @ApiProperty() unitCost: number;
  @ApiProperty({ description: 'Giá trị phần chưa có hóa đơn' })
  openAmount: number;
  @ApiProperty({ description: 'Số ngày đã chờ' }) daysWaiting: number;
  @ApiProperty({
    description: 'Số dòng hóa đơn cùng mã, cùng nhà cung cấp còn chưa khớp',
  })
  suggestionCount: number;
}

export class PendingOpenAmountDto {
  @ApiProperty() total: number;
  @ApiProperty() pageSubtotal: number;
  @ApiProperty({ description: 'Tổng từ dòng đầu đến hết trang hiện tại' })
  cumulative: number;
}

export class PendingReceiptLineListDto {
  @ApiProperty({ type: [PendingReceiptLineDto] })
  items: PendingReceiptLineDto[];
  @ApiProperty({ type: PaginationMetaDto }) pagination: PaginationMetaDto;
  @ApiProperty({
    description: 'Tổng giá trị đang chờ: `openAmount` theo danh sách lọc',
  })
  summaries: { openAmount: PendingOpenAmountDto };
}

export class ReceiptInvoiceCandidateDto {
  @ApiProperty() linkId: string;
  @ApiProperty() receiptLineId: string;
  @ApiProperty({ description: 'Id phiếu nhập hoặc hóa đơn được gợi ý' })
  documentId: string;
  @ApiProperty() documentNo: string;
  @ApiProperty({ example: '2026-12-25' }) documentDate: string;
  @ApiPropertyOptional({ nullable: true, type: String }) supplierName:
    | string
    | null;
  @ApiPropertyOptional({ nullable: true, type: String }) branchName:
    | string
    | null;
  @ApiProperty() itemCode: string;
  @ApiPropertyOptional({ nullable: true, type: String }) itemName:
    | string
    | null;
  @ApiPropertyOptional({ nullable: true, type: String }) unit: string | null;
  @ApiProperty() qty: number;
  @ApiProperty({ description: 'Số còn khớp được' }) openQty: number;
  @ApiProperty({
    description:
      'Số hai dòng này đã khớp với nhau; khớp thêm thì gửi tổng cũ cộng mới',
  })
  matchedQty: number;
  @ApiProperty({ description: 'Đơn giá trước thuế' }) unitPrice: number;
  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description:
      'Đơn giá hóa đơn lệch so với phiếu nhập, 0.04 là hóa đơn cao hơn 4%',
  })
  priceDiff: number | null;
  @ApiProperty() sameSupplier: boolean;
}

export class OpenOrderLineDto {
  @ApiProperty() orderId: string;
  @ApiProperty() orderNo: string;
  @ApiProperty({ example: '2026-12-25' }) orderDate: string;
  @ApiPropertyOptional({ nullable: true, type: String }) supplierName:
    | string
    | null;
  @ApiProperty() itemCode: string;
  @ApiProperty({ description: 'Số đã đặt chưa nhận' }) remainingQty: number;
  @ApiProperty() unitPrice: number;
}

export class MatchedReceiptDto {
  @ApiProperty({ description: 'Id của cặp khớp, dùng để gỡ' }) id: string;
  @ApiProperty() receiptLineId: string;
  @ApiProperty() qty: number;
  @ApiProperty({ enum: ['AUTO', 'MANUAL'] }) matchedBy: string;
  @ApiProperty() receiptId: string;
  @ApiProperty() receiptNo: string;
  @ApiProperty({ example: '2026-12-25' }) receiptDate: string;
  @ApiProperty() unitCost: number;
}

export class MatchedReceiptListDto {
  @ApiProperty({ type: [MatchedReceiptDto] }) items: MatchedReceiptDto[];
}

export class ReceiptInvoiceCandidatesDto {
  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description:
      'Số còn khớp được của dòng đang xét; null khi dòng chưa đủ điều kiện khớp',
  })
  openQty: number | null;
  @ApiProperty({ type: [ReceiptInvoiceCandidateDto] })
  items: ReceiptInvoiceCandidateDto[];
  @ApiProperty({
    type: [OpenOrderLineDto],
    description: 'Đơn mua cùng nhà cung cấp, cùng mã còn chưa nhận đủ hàng',
  })
  openOrders: OpenOrderLineDto[];
}

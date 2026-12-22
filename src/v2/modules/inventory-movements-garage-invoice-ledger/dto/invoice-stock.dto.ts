import {
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { PaginationMetaDto } from '@/common/dto/pagination-meta.dto';
import {
  StockBalanceItemDto,
  StockBalanceListResponseDto,
} from '@/v2/core/flows/inventory-movements';
import { INVOICE_ITEM_LINK_STATUSES } from '../entities/invoice-item-link-garage.entity';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
export const INVOICE_LINK_SCOPES = ['garage', 'all'] as const;
export type InvoiceLinkScope = (typeof INVOICE_LINK_SCOPES)[number];

/** Query danh sách dòng hóa đơn theo trạng thái ghép với mã hàng garage. */
const STATUS_LIST_PATTERN = new RegExp(
  `^(${INVOICE_ITEM_LINK_STATUSES.join('|')})(,(${INVOICE_ITEM_LINK_STATUSES.join('|')}))*$`,
);

export class QueryInvoiceItemLinkDto {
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
    description: 'Một hoặc nhiều trạng thái, cách nhau bằng dấu phẩy',
    example: 'PENDING,SHORT',
  })
  @IsOptional()
  @Matches(STATUS_LIST_PATTERN, {
    message: 'status phải là danh sách trạng thái ghép hợp lệ',
  })
  status?: string;

  @ApiPropertyOptional({ enum: ['IN', 'OUT'] })
  @IsOptional()
  @IsIn(['IN', 'OUT'])
  direction?: 'IN' | 'OUT';

  @ApiPropertyOptional({
    enum: INVOICE_LINK_SCOPES,
    default: 'garage',
    description:
      '`garage`: chỉ hóa đơn đã có ít nhất một dòng ghép mã hàng garage. `all`: mọi hóa đơn.',
  })
  @IsOptional()
  @IsIn(INVOICE_LINK_SCOPES)
  scope?: InvoiceLinkScope;

  @ApiPropertyOptional({
    description: 'Tìm theo số hóa đơn, tên hàng, mã hàng',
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

/** Ghép tay một dòng hóa đơn: gửi `itemCode` để ghép, hoặc `ignored` để bỏ qua / bỏ đánh dấu bỏ qua. */
export class UpdateInvoiceItemLinkDto {
  @ApiPropertyOptional({ description: 'Mã hàng trong danh mục garage' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  itemCode?: string;

  @ApiPropertyOptional({
    description: '`true`: dòng không phải hàng kho. `false`: đưa về chờ ghép.',
  })
  @IsOptional()
  @IsBoolean()
  ignored?: boolean;
}

/** Quét lại hóa đơn trong một khoảng ngày để tự ghép và ghi kho hóa đơn. */
export class RescanInvoiceStockDto {
  @ApiProperty({ example: '2026-12-01' })
  @Matches(DATE_ONLY)
  dateFrom: string;

  @ApiProperty({ example: '2026-12-31' })
  @Matches(DATE_ONLY)
  dateTo: string;
}

export class InvoiceItemLinkResponseDto {
  @ApiProperty({ description: 'Id dòng hóa đơn (`finance_invoice_items.id`)' })
  id: string;
  @ApiProperty() invoiceId: string;
  @ApiProperty() invoiceNo: string;
  @ApiPropertyOptional({ nullable: true, type: String }) serialNo:
    | string
    | null;
  @ApiProperty({ example: '2026-12-22' }) invoiceDate: string;
  @ApiProperty({ enum: ['IN', 'OUT'] }) direction: string;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Người bán (hóa đơn mua) hoặc người mua (hóa đơn bán)',
  })
  partnerName: string | null;
  @ApiPropertyOptional({ nullable: true, type: Number }) lineNo: number | null;
  @ApiPropertyOptional({ nullable: true, type: String }) description:
    | string
    | null;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Mã hàng ghi trên hóa đơn',
  })
  sourceItemCode: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) unit: string | null;
  @ApiProperty() qty: number;
  @ApiProperty({ description: 'Đơn giá trước thuế trên hóa đơn' })
  unitPrice: number;
  @ApiProperty({ enum: INVOICE_ITEM_LINK_STATUSES }) status: string;
  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Mã hàng garage đã ghép',
  })
  itemCode: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) itemName:
    | string
    | null;
  @ApiPropertyOptional({ nullable: true, enum: ['AUTO', 'MANUAL'] })
  matchedBy: string | null;
  @ApiPropertyOptional({ nullable: true, type: String }) note: string | null;
}

export class InvoiceItemLinkListResponseDto {
  @ApiProperty({ type: [InvoiceItemLinkResponseDto] })
  items: InvoiceItemLinkResponseDto[];
  @ApiProperty({ type: PaginationMetaDto }) pagination: PaginationMetaDto;
  @ApiProperty({
    description:
      'Số dòng theo trạng thái ghép trong cùng bộ lọc (không tính `status`)',
    type: 'object',
    additionalProperties: { type: 'number' },
  })
  extraData: { statusCounts: Record<string, number> };
}

export class RescanInvoiceStockResponseDto {
  @ApiProperty() invoices: number;
  @ApiProperty({ description: 'Số dòng vừa tự ghép' }) matched: number;
  @ApiProperty({ description: 'Số dòng vừa ghi sổ' }) posted: number;
  @ApiProperty({ description: 'Số dòng bán vượt tồn kho hóa đơn' })
  short: number;
  @ApiProperty({ description: 'Số dòng vừa đảo sổ' }) reversed: number;
}

/** Một mã trong danh mục xuất hóa đơn: tồn kho hóa đơn kèm tồn kho thật để so. */
export class InvoiceStockBalanceItemDto extends StockBalanceItemDto {
  @ApiProperty({ description: 'Tồn kho thật (sổ GARAGE) của cùng mã hàng' })
  realQtyOnHand: number;
}

export class InvoiceStockBalanceListResponseDto extends StockBalanceListResponseDto {
  @ApiProperty({
    type: 'array',
    items: { $ref: getSchemaPath(InvoiceStockBalanceItemDto) },
  })
  declare items: InvoiceStockBalanceItemDto[];
}

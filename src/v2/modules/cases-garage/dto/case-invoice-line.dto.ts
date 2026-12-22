import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { InvoiceLinesSummary } from '../helpers/case-invoice-lines.helper';

/** Số dòng hóa đơn tối đa của một phiếu. */
export const INVOICE_LINES_MAX = 300;

/** Một dòng xuất hóa đơn khi lưu. Thành tiền do server tính. */
export class CaseInvoiceLineInputDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  productCode?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  productName?: string | null;

  @ApiPropertyOptional({ description: 'DV = dịch vụ, PT = phụ tùng' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  productTypeCode?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  unitName?: string | null;

  @ApiPropertyOptional({ description: 'Bỏ trống là 1' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  quantity?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  lineDiscountAmount?: number | null;

  @ApiPropertyOptional({ description: 'VAT %' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  taxRate?: number | null;

  @ApiPropertyOptional({ format: 'uuid', description: 'Dòng thực làm nguồn' })
  @IsOptional()
  @IsUUID()
  sourceLineId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  lineNumber?: number;
}

/**
 * Thay cả bộ dòng hóa đơn. Mảng rỗng là xóa hết (khi đó phiếu chưa đủ điều kiện Hoàn thành).
 * Gửi kèm `separateInvoiceLines` để bật/tắt chế độ cùng lúc với lưu dòng (một transaction).
 */
export class ReplaceCaseInvoiceLinesDto {
  @ApiPropertyOptional({
    description:
      'Bật/tắt chế độ xuất hóa đơn theo hạng mục riêng. Bỏ trống là giữ nguyên. Tắt thì `items` phải rỗng; dòng đã lưu giữ nguyên.',
  })
  @IsOptional()
  @IsBoolean()
  separateInvoiceLines?: boolean;

  @ApiProperty({ type: [CaseInvoiceLineInputDto] })
  @IsArray()
  @ArrayMaxSize(INVOICE_LINES_MAX)
  @ValidateNested({ each: true })
  @Type(() => CaseInvoiceLineInputDto)
  items: CaseInvoiceLineInputDto[];
}

export const CASE_LINE_SETS = ['ACTUAL', 'INVOICE'] as const;
export type CaseLineSet = (typeof CASE_LINE_SETS)[number];

/** Chọn bộ dòng khi xuất báo giá. Phiếu bật dòng hóa đơn riêng thì bắt buộc. */
export class RepairQuoteExportQueryDto {
  @ApiPropertyOptional({ enum: CASE_LINE_SETS })
  @IsOptional()
  @IsIn(CASE_LINE_SETS)
  lineSet?: CaseLineSet;
}

export interface CaseInvoiceLineResponse {
  id: string;
  lineNumber: number;
  description: string | null;
  productCode: string | null;
  productName: string | null;
  productTypeCode: string | null;
  unitName: string | null;
  quantity: number | null;
  unitPrice: number | null;
  lineDiscountAmount: number | null;
  taxRate: number | null;
  amountBeforeTax: number;
  amountWithTax: number;
  sourceLineId: string | null;
}

export interface CaseInvoiceLinesResponse {
  items: CaseInvoiceLineResponse[];
  summary: InvoiceLinesSummary;
}

export type CaseInvoiceLineDraftResponse = Omit<CaseInvoiceLineResponse, 'id'>;

export interface CaseInvoiceLinesDraftResponse {
  items: CaseInvoiceLineDraftResponse[];
  summary: InvoiceLinesSummary;
}

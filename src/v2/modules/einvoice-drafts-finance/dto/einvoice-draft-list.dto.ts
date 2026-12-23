import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  EinvoiceDraftStatus,
  type EinvoiceDraftResponse,
} from '@/v2/core/engines/sinvoice';
import type { ManualEinvoiceDto } from './manual-einvoice.dto';

export class QueryEinvoiceDraftsDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number = 20;

  @ApiPropertyOptional({
    description: 'Tìm theo mã chứng từ, người mua, MST, mã giao dịch, số HĐ',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;

  @ApiPropertyOptional({ enum: EinvoiceDraftStatus })
  @IsOptional()
  @IsEnum(EinvoiceDraftStatus)
  status?: EinvoiceDraftStatus;

  @ApiPropertyOptional({ description: '`GARAGE_CASE` hoặc `MANUAL`' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  documentType?: string;
}

/** Một dòng của danh sách nháp chung. */
export interface EinvoiceDraftListItem extends EinvoiceDraftResponse {
  documentType: string;
  documentId: string;
  documentCode: string | null;
  branchId: string | null;
  /** Nội dung đã nhập, để mở lại form; chỉ có ở nháp nhập tay. */
  manual: ManualEinvoiceDto | null;
  /** Hóa đơn đồng bộ từ Cổng Thuế ứng với nháp đã phát hành; `null` khi chưa đồng bộ về. */
  financeInvoiceId: string | null;
}

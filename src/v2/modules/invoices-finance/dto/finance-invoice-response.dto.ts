import { ApiPropertyOptional } from '@nestjs/swagger';
import type { SuggestedAccounting } from '@/v2/core/data/chart-of-accounts';
import {
  BaseInvoiceLineResponseDto,
  BaseInvoiceResponseDto,
  InvoiceBranchDto,
} from '@/v2/core/data/invoices';
import { InvoiceRelationDto } from './invoice-relation.dto';

export class FinanceInvoiceLineResponseDto extends BaseInvoiceLineResponseDto {}
export class FinanceInvoiceResponseDto extends BaseInvoiceResponseDto {
  /** Mã và tên phân loại, chỉ có ở list, detail và sau khi lưu. */
  @ApiPropertyOptional()
  categoryCode?: string;

  @ApiPropertyOptional()
  categoryName?: string;

  /** Hóa đơn điều chỉnh, thay thế liên quan; chỉ có ở list và detail. */
  @ApiPropertyOptional({ type: [InvoiceRelationDto] })
  relations?: InvoiceRelationDto[];

  /** Tổng sau các lần điều chỉnh; chỉ có khi hóa đơn đã bị điều chỉnh. */
  @ApiPropertyOptional()
  adjustedTotalAmount?: number;

  /** Chỉ có ở list và detail; `null` = chưa có quy tắc phù hợp. */
  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    nullable: true,
  })
  suggestedAccounting?: SuggestedAccounting | null;
}

export {
  InvoiceBranchDto,
  FinanceInvoiceLineResponseDto as InvoiceItemResponseDto,
  FinanceInvoiceResponseDto as InvoiceResponseDto,
};

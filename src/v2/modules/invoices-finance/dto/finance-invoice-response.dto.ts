import { ApiPropertyOptional } from '@nestjs/swagger';
import type { SuggestedAccounting } from '@/v2/core/data/chart-of-accounts';
import {
  BaseInvoiceLineResponseDto,
  BaseInvoiceResponseDto,
  InvoiceBranchDto,
} from '@/v2/core/data/invoices';

export class FinanceInvoiceLineResponseDto extends BaseInvoiceLineResponseDto {}
export class FinanceInvoiceResponseDto extends BaseInvoiceResponseDto {
  /** Mã và tên phân loại, chỉ có ở list, detail và sau khi lưu. */
  @ApiPropertyOptional()
  categoryCode?: string;

  @ApiPropertyOptional()
  categoryName?: string;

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

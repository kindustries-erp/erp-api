import { ApiPropertyOptional } from '@nestjs/swagger';
import type { SuggestedAccounting } from '@/v2/core/chart-of-accounts-core';
import {
  BaseInvoiceLineResponseDto,
  BaseInvoiceResponseDto,
  InvoiceBranchDto,
} from '@/v2/core/invoices-core';

export class FinanceInvoiceLineResponseDto extends BaseInvoiceLineResponseDto {}
export class FinanceInvoiceResponseDto extends BaseInvoiceResponseDto {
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

import {
  BaseInvoiceLineResponseDto,
  BaseInvoiceResponseDto,
  InvoiceBranchDto,
} from '@/v2/core/invoices-core';

export class FinanceInvoiceLineResponseDto extends BaseInvoiceLineResponseDto {}
export class FinanceInvoiceResponseDto extends BaseInvoiceResponseDto {}

export {
  InvoiceBranchDto,
  FinanceInvoiceLineResponseDto as InvoiceItemResponseDto,
  FinanceInvoiceResponseDto as InvoiceResponseDto,
};

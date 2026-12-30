import type {
  CashflowManagementRow,
  LinkedInvoiceRow,
} from '../dto/cashflow-management-response.dto';

export const CASHFLOW_ANSWER_VERDICTS = [
  'CANCELLED',
  'NETTED_FULL',
  'NETTED_PARTIAL',
  'LINKED_NOT_NETTED',
  'NO_INVOICE_NEEDED',
  'INVOICE_PENDING',
  'NOT_LINKED',
] as const;

export type CashflowAnswerVerdict = (typeof CASHFLOW_ANSWER_VERDICTS)[number];

export interface CashflowAnswerFacts extends Pick<
  CashflowManagementRow,
  'status' | 'cashflowPurpose' | 'invoiceStatus' | 'netoffStatus'
> {
  linkedInvoices: Pick<LinkedInvoiceRow, 'invoiceId'>[];
}

/**
 * Kết luận về hóa đơn của một dòng tiền. Việc đã xảy ra (đã cấn, đã gắn) đứng trước khai báo
 * (không hóa đơn, chờ hóa đơn), để khai báo cũ không che mất cấn trừ thật.
 */
export function cashflowVerdictOf(
  line: CashflowAnswerFacts,
): CashflowAnswerVerdict {
  if (line.status === 'CANCELLED') return 'CANCELLED';
  if (line.netoffStatus === 'FULL') return 'NETTED_FULL';
  if (line.netoffStatus === 'PARTIAL') return 'NETTED_PARTIAL';
  if (line.linkedInvoices.length) return 'LINKED_NOT_NETTED';
  if (
    line.cashflowPurpose === 'INTERNAL_TRANSFER' ||
    line.invoiceStatus === 'NONE'
  ) {
    return 'NO_INVOICE_NEEDED';
  }
  return line.invoiceStatus === 'PENDING' ? 'INVOICE_PENDING' : 'NOT_LINKED';
}

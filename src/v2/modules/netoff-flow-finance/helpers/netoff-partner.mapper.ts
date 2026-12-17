import type {
  NetoffHistoryDto,
  NetoffOpenInvoiceDto,
} from '../dto/netoff-response.dto';
import type { NetoffInvoiceInfoRow } from './netoff-flow.mapper';

export interface NetoffOpenInvoiceRow extends NetoffInvoiceInfoRow {
  id: string;
  netted_with_source: boolean;
  open_total: number | string;
  open_count: number | string;
}

export interface NetoffHistoryRow {
  id: string;
  target_id: string;
  amount: number | string;
  origin: string;
  created_at: Date | string;
  reversed_at: Date | string | null;
  reverse_reason: string | null;
  code: string | null;
  created_by_name: string | null;
  reversed_by_name: string | null;
  batch_file_name: string | null;
}

export function toNetoffOpenInvoice(
  row: NetoffOpenInvoiceRow,
  proposed: number,
): NetoffOpenInvoiceDto {
  return {
    invoiceId: row.id,
    code: row.code || row.id,
    issueDate: row.issue_date,
    totalAmount: Number(row.total_amount ?? 0),
    remaining: Number(row.remaining ?? 0),
    proposed,
  };
}

export function toNetoffHistoryDto(row: NetoffHistoryRow): NetoffHistoryDto {
  return {
    id: row.id,
    code: row.code || row.target_id,
    amount: Number(row.amount),
    origin: row.origin,
    createdAt: new Date(row.created_at).toISOString(),
    createdBy: row.created_by_name,
    reversedAt: row.reversed_at
      ? new Date(row.reversed_at).toISOString()
      : null,
    reversedBy: row.reversed_by_name,
    reverseReason: row.reverse_reason,
    batchFileName: row.batch_file_name,
  };
}

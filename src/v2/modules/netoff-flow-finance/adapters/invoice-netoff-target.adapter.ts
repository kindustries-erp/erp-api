import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  NETOFF_BLOCKED_TAX_STATUSES,
  TAX_INVOICE_STATUS,
} from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import type {
  NetoffDirection,
  NetoffTarget,
  NetoffTargetPort,
} from '@/v2/core/flows/netoff';

import {
  LOCK_NETOFF_INVOICES_SQL,
  NETOFF_INVOICES_SQL,
} from '../helpers/netoff-flow.sql';

export const INVOICE_TARGET_TYPE = 'INVOICE';

export interface NetoffInvoiceRow {
  id: string;
  code: string | null;
  cash_direction: NetoffDirection;
  total_amount: number | string;
  tax_invoice_status: number | null;
  is_deleted: boolean;
  /** Tổng có dấu của các hóa đơn điều chỉnh đã ghép. */
  adjustment_amount: number | string;
  /** Tiền cấn vào hóa đơn điều chỉnh từ trước khi ghép, đã tính cho hóa đơn này. */
  linked_cash: number | string;
  /** Mã hóa đơn gốc nếu chính hóa đơn này là hóa đơn điều chỉnh đã ghép. */
  original_code: string | null;
  /** Hóa đơn gốc mà hóa đơn này nhắc tới có trong hệ thống. */
  original_found: boolean;
}

export function invoiceNetoffBlockedReason(
  row: NetoffInvoiceRow,
): string | null {
  const status = Number(row.tax_invoice_status ?? 0);
  if (row.is_deleted) return 'Hóa đơn đã xóa';
  if (NETOFF_BLOCKED_TAX_STATUSES.includes(status)) {
    return status === TAX_INVOICE_STATUS.REPLACED
      ? 'Hóa đơn đã bị thay thế, hãy cấn trừ vào hóa đơn thay thế'
      : 'Hóa đơn đã bị hủy';
  }
  if (row.original_code) {
    return `Hóa đơn điều chỉnh đã tính vào ${row.original_code}, hãy cấn trừ vào hóa đơn gốc đó`;
  }
  // Điều chỉnh tăng mà hóa đơn gốc không có trong hệ thống thì không còn chỗ nào khác để cấn.
  if (
    Number(row.total_amount) < 0 ||
    (status === TAX_INVOICE_STATUS.ADJUSTMENT && row.original_found)
  ) {
    return 'Hóa đơn điều chỉnh chưa ghép, hãy ghép vào hóa đơn gốc rồi cấn trừ vào hóa đơn gốc';
  }
  return null;
}

export function toInvoiceNetoffTarget(row: NetoffInvoiceRow): NetoffTarget {
  const payableCents =
    Math.round(Number(row.total_amount) * 100) +
    Math.round(Number(row.adjustment_amount) * 100) -
    Math.round(Number(row.linked_cash) * 100);
  return {
    id: row.id,
    code: row.code || row.id,
    direction: row.cash_direction,
    payable: Math.max(0, payableCents) / 100,
    blockedReason: invoiceNetoffBlockedReason(row),
  };
}

/** Đích `INVOICE`: hóa đơn điện tử, cấn một phần được, hạn mức riêng cho hóa đơn. */
@Injectable()
export class InvoiceNetoffTargetAdapter implements NetoffTargetPort {
  readonly targetType = INVOICE_TARGET_TYPE;
  readonly pool = INVOICE_TARGET_TYPE;
  readonly allOrNothing = false;

  async lock(manager: EntityManager, ids: string[]): Promise<NetoffTarget[]> {
    if (!ids.length) return [];
    await manager.query(LOCK_NETOFF_INVOICES_SQL, [ids]);
    const rows = (await manager.query(NETOFF_INVOICES_SQL, [
      ids,
    ])) as NetoffInvoiceRow[];
    return rows.map(toInvoiceNetoffTarget);
  }
}

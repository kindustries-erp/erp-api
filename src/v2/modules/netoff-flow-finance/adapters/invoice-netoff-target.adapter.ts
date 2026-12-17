import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  NETOFF_BLOCKED_TAX_STATUSES,
  TAX_INVOICE_STATUS,
} from '@/v2/core/invoices-core/helpers/invoice-tax-status.helper';
import type {
  NetoffDirection,
  NetoffTarget,
  NetoffTargetPort,
} from '@/v2/core/netoff-flow-core';

import { LOCK_NETOFF_INVOICES_SQL } from '../helpers/netoff-flow.sql';

export const INVOICE_TARGET_TYPE = 'INVOICE';

export interface NetoffInvoiceRow {
  id: string;
  code: string | null;
  cash_direction: NetoffDirection;
  total_amount: number | string;
  tax_invoice_status: number | null;
  is_deleted: boolean;
  offset_amount: number | string;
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
  if (
    status === TAX_INVOICE_STATUS.ADJUSTMENT ||
    Number(row.total_amount) < 0
  ) {
    return 'Hóa đơn điều chỉnh/âm không cấn trừ';
  }
  return null;
}

export function toInvoiceNetoffTarget(row: NetoffInvoiceRow): NetoffTarget {
  const payableCents =
    Math.round(Number(row.total_amount) * 100) -
    Math.round(Number(row.offset_amount) * 100);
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
    const rows = (await manager.query(LOCK_NETOFF_INVOICES_SQL, [
      ids,
    ])) as NetoffInvoiceRow[];
    return rows.map(toInvoiceNetoffTarget);
  }
}

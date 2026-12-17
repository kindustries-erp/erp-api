import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  NETOFF_BLOCKED_TAX_STATUSES,
  TAX_INVOICE_STATUS,
} from '@/v2/core/invoices-core/helpers/invoice-tax-status.helper';
import type {
  CashflowLinkDirection,
  CashflowLinkTarget,
  CashflowLinkTargetPort,
} from '@/v2/core/cashflow-links-flow-core';

import { LOCK_FINANCE_INVOICES_SQL } from '../helpers/finance-invoice-link.sql';

interface InvoiceLockRow {
  id: string;
  code: string | null;
  cash_direction: CashflowLinkDirection | null;
  amount: number | string;
  issue_date: string | null;
  tax_invoice_status: number | null;
  partner_id: string | null;
}

/** Lý do chặn link theo trạng thái thuế: HĐ bị thay thế (4) hoặc bị hủy (6). */
export function invoiceLinkBlockedReason(
  taxInvoiceStatus: number | null | undefined,
): string | null {
  if (
    taxInvoiceStatus == null ||
    !NETOFF_BLOCKED_TAX_STATUSES.includes(Number(taxInvoiceStatus))
  ) {
    return null;
  }
  return Number(taxInvoiceStatus) === TAX_INVOICE_STATUS.REPLACED
    ? 'Hóa đơn đã bị thay thế, hãy liên kết hóa đơn thay thế'
    : 'Hóa đơn đã bị hủy, không liên kết được';
}

export function toInvoiceLinkTarget(row: InvoiceLockRow): CashflowLinkTarget {
  return {
    id: row.id,
    code: row.code || row.id,
    direction: row.cash_direction,
    amount: Number(row.amount) || 0,
    issueDate: row.issue_date,
    partnerId: row.partner_id,
    blockedReason: invoiceLinkBlockedReason(row.tax_invoice_status),
  };
}

/** Cổng đích `INVOICE` của cashflow-links-flow-finance: đọc và khóa `finance_invoices`, không ghi. */
@Injectable()
export class FinanceInvoiceLinkAdapter implements CashflowLinkTargetPort {
  readonly documentType = 'INVOICE';

  async lockTargets(
    manager: EntityManager,
    ids: string[],
  ): Promise<CashflowLinkTarget[]> {
    if (!ids.length) return [];
    const rows = (await manager.query(LOCK_FINANCE_INVOICES_SQL, [
      ids,
    ])) as InvoiceLockRow[];
    return rows.map(toInvoiceLinkTarget);
  }
}

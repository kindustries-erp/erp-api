import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { NetoffSource, NetoffSourcePort } from '@/v2/core/flows/netoff';
import {
  invoiceNetoffBlockedReason,
  type NetoffInvoiceRow,
} from '@/v2/modules/netoff-flow-finance/adapters/invoice-netoff-target.adapter';
import {
  LOCK_NETOFF_INVOICES_SQL,
  NETOFF_INVOICES_SQL,
} from '@/v2/modules/netoff-flow-finance/helpers/netoff-flow.sql';

import { INVOICE_SOURCE_TYPE } from '../helpers/debt-invoices.sql';
import { minus } from '../rules/debt-invoices.rules';

/**
 * Hóa đơn làm nguồn: sức chứa là tổng sau điều chỉnh. Tiền đã thu, chi qua sao kê không trừ vào đây vì
 * "đã trả tiền" và "đã có hóa đơn" là hai việc độc lập.
 */
export function toInvoiceSource(row: NetoffInvoiceRow): NetoffSource {
  const amount = minus(
    Number(row.total_amount),
    -Number(row.adjustment_amount ?? 0),
  );
  return {
    id: row.id,
    code: row.code || row.id,
    direction: row.cash_direction,
    amount: Math.max(0, amount),
    blockedReason: invoiceNetoffBlockedReason(row),
  };
}

@Injectable()
export class InvoiceSourceAdapter implements NetoffSourcePort {
  readonly sourceType = INVOICE_SOURCE_TYPE;
  readonly notFoundMessage = 'Không tìm thấy hóa đơn';

  async lock(manager: EntityManager, ids: string[]): Promise<NetoffSource[]> {
    if (!ids.length) return [];
    await manager.query(LOCK_NETOFF_INVOICES_SQL, [ids]);
    const rows: NetoffInvoiceRow[] = await manager.query(NETOFF_INVOICES_SQL, [
      ids,
    ]);
    return rows.map(toInvoiceSource);
  }
}

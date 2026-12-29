import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import type { NetoffTarget, NetoffTargetPort } from '@/v2/core/flows/netoff';

import {
  GARAGE_DEBT_TARGET_TYPE,
  LOCK_DEBTS_SQL,
} from '../helpers/debt-invoices.sql';
import {
  type DebtForInvoice,
  debtInvoiceBlockedReason,
} from '../rules/debt-invoices.rules';

export interface LockedDebtRow extends DebtForInvoice {
  partyLabel: string;
}

const PARTY_LABEL: Record<string, string> = {
  CUSTOMER: 'Khách',
  INSURER: 'Bảo hiểm',
  SUPPLIER: 'Nhà cung cấp',
};

/** Khoản thu ứng với hóa đơn đầu ra (tiền vào), khoản chi ứng với hóa đơn đầu vào (tiền ra). */
export function toDebtTarget(row: LockedDebtRow): NetoffTarget {
  const party = PARTY_LABEL[row.partyType];
  return {
    id: row.id,
    code: party ? `${party} ${row.partyLabel}` : row.partyLabel,
    direction: row.direction === 'RECEIVABLE' ? 'IN' : 'OUT',
    payable: row.originalAmount,
    blockedReason: debtInvoiceBlockedReason(row),
  };
}

/** Khoản nợ garage làm đích. Chỉ khóa và đọc, không ghi `debts_garage`. */
@Injectable()
export class GarageDebtTargetAdapter implements NetoffTargetPort {
  readonly targetType = GARAGE_DEBT_TARGET_TYPE;
  readonly pool = GARAGE_DEBT_TARGET_TYPE;
  readonly allOrNothing = false;

  async lock(manager: EntityManager, ids: string[]): Promise<NetoffTarget[]> {
    if (!ids.length) return [];
    const rows: LockedDebtRow[] = await manager.query(LOCK_DEBTS_SQL, [ids]);
    return rows.map(toDebtTarget);
  }
}

import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  BANK_LOAN_MESSAGE,
  isBankLoanCounterparty,
} from '@/common/utils/bank-loan-counterparty';
import type {
  NetoffDirection,
  NetoffSource,
  NetoffSourcePort,
} from '@/v2/core/netoff-flow-core';

import { LOCK_NETOFF_SOURCES_SQL } from '../helpers/netoff-flow.sql';

export const CASHFLOW_SOURCE_TYPE = 'CASHFLOW';

interface SourceRow {
  id: string;
  voucher_code: string;
  status: string;
  is_deleted: boolean;
  direction: NetoffDirection;
  amount: number | string;
  description: string | null;
  correspondent_name: string | null;
  correspondent_account: string | null;
}

/** Chỉ dòng tiền đã phát sinh mới cấn trừ được. */
const SETTLED_STATUSES = ['PAID', 'APPROVED'];

/** Nguồn cấn trừ: dòng tiền V2 (sao kê, sổ quỹ). Khóa dòng tiền V2. */
@Injectable()
export class CashflowNetoffSourceAdapter implements NetoffSourcePort {
  readonly sourceType = CASHFLOW_SOURCE_TYPE;

  async lock(manager: EntityManager, ids: string[]): Promise<NetoffSource[]> {
    if (!ids.length) return [];
    const rows = (await manager.query(LOCK_NETOFF_SOURCES_SQL, [
      ids,
    ])) as SourceRow[];
    return rows.map((row) => ({
      id: row.id,
      code: row.voucher_code,
      direction: row.direction,
      amount: Number(row.amount) || 0,
      blockedReason: this.blockedReason(row),
    }));
  }

  private blockedReason(row: SourceRow): string | null {
    if (row.is_deleted) return 'Dòng tiền đã xóa';
    if (!SETTLED_STATUSES.includes(row.status)) {
      return 'Dòng tiền chưa phát sinh hoặc đã hủy';
    }
    const loan = isBankLoanCounterparty({
      description: row.description,
      correspondentName: row.correspondent_name,
      correspondentAccount: row.correspondent_account,
    });
    return loan ? BANK_LOAN_MESSAGE : null;
  }
}

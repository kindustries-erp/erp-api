import { BadRequestException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { assertNotBankLoanTransaction } from '@/common/utils/bank-loan-counterparty';
import type {
  NetoffDirection,
  NetoffSource,
  NetoffSourcePort,
} from '@/v2/core/netoff-flow-core';

import {
  LOCK_LEGACY_TRANSACTIONS_SQL,
  LOCK_NETOFF_SOURCES_SQL,
} from '../helpers/netoff-flow.sql';

export const CASHFLOW_SOURCE_TYPE = 'CASHFLOW';

interface SourceRow {
  id: string;
  voucher_code: string;
  status: string;
  is_deleted: boolean;
  direction: NetoffDirection;
  amount: number | string;
}

/** Chỉ dòng tiền đã phát sinh mới cấn trừ được. */
const SETTLED_STATUSES = ['PAID', 'APPROVED'];

/** Nguồn cấn trừ: dòng tiền V2 (sao kê, sổ quỹ). Khóa dòng V2 rồi dòng V1 cùng id. */
@Injectable()
export class CashflowNetoffSourceAdapter implements NetoffSourcePort {
  readonly sourceType = CASHFLOW_SOURCE_TYPE;

  async lock(manager: EntityManager, ids: string[]): Promise<NetoffSource[]> {
    if (!ids.length) return [];
    const rows = (await manager.query(LOCK_NETOFF_SOURCES_SQL, [
      ids,
    ])) as SourceRow[];
    const legacy = (await manager.query(LOCK_LEGACY_TRANSACTIONS_SQL, [
      ids,
    ])) as { id: string }[];
    const mirrored = new Set(legacy.map((r) => r.id));
    const sources: NetoffSource[] = [];
    for (const row of rows) {
      sources.push({
        id: row.id,
        code: row.voucher_code,
        direction: row.direction,
        amount: Number(row.amount) || 0,
        blockedReason: await this.blockedReason(manager, row, mirrored),
      });
    }
    return sources;
  }

  private async blockedReason(
    manager: EntityManager,
    row: SourceRow,
    mirrored: Set<string>,
  ): Promise<string | null> {
    if (row.is_deleted) return 'Dòng tiền đã xóa';
    if (!SETTLED_STATUSES.includes(row.status)) {
      return 'Dòng tiền chưa phát sinh hoặc đã hủy';
    }
    if (!mirrored.has(row.id)) {
      return 'Dòng tiền chưa đồng bộ sang sổ giao dịch cũ';
    }
    try {
      await assertNotBankLoanTransaction(manager, row.id);
    } catch (error) {
      if (error instanceof BadRequestException) return error.message;
      throw error;
    }
    return null;
  }
}

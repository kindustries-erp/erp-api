import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { type EntityManager, IsNull } from 'typeorm';

import type { NetoffPair } from '@/v2/core/netoff-flow-core';

import { CASHFLOW_SOURCE_TYPE } from '@/v2/modules/netoff-flow-finance/adapters/cashflow-netoff-source.adapter';
import { INVOICE_TARGET_TYPE } from '@/v2/modules/netoff-flow-finance/adapters/invoice-netoff-target.adapter';
import { NetoffLedgerAdapter } from '@/v2/modules/netoff-flow-finance/adapters/netoff-ledger.adapter';
import { NetoffAllocation } from '@/v2/modules/netoff-flow-finance/entities/netoff-allocation.entity';
import {
  DELETE_LEGACY_PAIR_SQL,
  LEGACY_PAIR_DIFF_SQL,
  RELATED_INVOICE_IDS_SQL,
  UPSERT_LEGACY_PAIR_SQL,
} from './legacy-netoff-bridge.sql';

export const LEGACY_SYNC_REASON = 'Đồng bộ từ cấn trừ V1';

export interface LegacyPairDiff {
  source_id: string;
  target_id: string;
  legacy_amount: number | string;
  ledger_amount: number | string;
  ledger_ids: string[];
}

/**
 * Chỗ duy nhất chạm cấn trừ V1 (`erp_invoice_voucher_netoff`). Hai chiều:
 * kéo cặp V1 vào sổ V2 trước khi tính số dư, và soi tổng sổ V2 sang V1 sau khi ghi.
 * V1 là chuẩn với phần V1 đã ghi sau lần soi cuối. Tắt V1 thì gỡ file này.
 */
@Injectable()
export class LegacyNetoffBridgeAdapter {
  constructor(private readonly ledger: NetoffLedgerAdapter) {}

  async relatedTargetIds(
    manager: EntityManager,
    sourceIds: string[],
  ): Promise<Map<string, string[]>> {
    const rows = (await manager.query(RELATED_INVOICE_IDS_SQL, [
      sourceIds,
    ])) as {
      id: string;
    }[];
    return new Map([[INVOICE_TARGET_TYPE, rows.map((r) => r.id)]]);
  }

  async syncBeforeWrite(
    manager: EntityManager,
    scope: { sourceIds: string[]; targetIds: Map<string, string[]> },
  ): Promise<number> {
    const diffs = await this.findDiffs(
      manager,
      scope.sourceIds,
      scope.targetIds.get(INVOICE_TARGET_TYPE) ?? [],
    );
    for (const diff of diffs) await this.applyDiff(manager, diff);
    return diffs.length;
  }

  findDiffs(
    manager: EntityManager,
    sourceIds: string[],
    invoiceIds: string[],
  ): Promise<LegacyPairDiff[]> {
    return manager.query(LEGACY_PAIR_DIFF_SQL, [sourceIds, invoiceIds]);
  }

  async mirror(manager: EntityManager, pairs: NetoffPair[]): Promise<void> {
    for (const pair of pairs) {
      if (pair.targetType !== INVOICE_TARGET_TYPE) continue;
      const where = {
        sourceType: CASHFLOW_SOURCE_TYPE,
        sourceId: pair.sourceId,
        targetType: pair.targetType,
        targetId: pair.targetId,
        reversedAt: IsNull(),
        reversalOfId: IsNull(),
      };
      const active = await manager.find(NetoffAllocation, { where });
      const cents = active.reduce(
        (sum, row) => sum + Math.round(Number(row.amount) * 100),
        0,
      );
      const params = [pair.sourceId, pair.targetId, cents / 100];
      await manager.query(DELETE_LEGACY_PAIR_SQL, params);
      if (cents) await manager.query(UPSERT_LEGACY_PAIR_SQL, params);
    }
  }

  /** Đảo các dòng sổ của cặp rồi ghi một dòng LEGACY đúng bằng tổng V1. */
  private async applyDiff(
    manager: EntityManager,
    diff: LegacyPairDiff,
  ): Promise<void> {
    await this.ledger.reverse(manager, diff.ledger_ids, {
      actorId: null,
      reason: LEGACY_SYNC_REASON,
    });
    const amount = Number(diff.legacy_amount);
    if (amount <= 0) return;
    await manager.save(
      NetoffAllocation,
      manager.create(NetoffAllocation, {
        sourceType: CASHFLOW_SOURCE_TYPE,
        sourceId: diff.source_id,
        targetType: INVOICE_TARGET_TYPE,
        targetId: diff.target_id,
        pool: INVOICE_TARGET_TYPE,
        amount: amount.toFixed(2),
        idempotencyKey: `legacy:${randomUUID()}`,
        origin: 'LEGACY',
        mirroredAt: new Date(),
        note: LEGACY_SYNC_REASON,
      }),
    );
  }
}

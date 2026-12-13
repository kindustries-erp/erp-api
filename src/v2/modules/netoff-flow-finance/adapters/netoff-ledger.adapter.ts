import { Injectable } from '@nestjs/common';
import { type EntityManager, In } from 'typeorm';

import type {
  NetoffAllocationRecord,
  NetoffLedgerPort,
  NetoffNewAllocation,
} from '@/v2/core/netoff-flow-core';

import { NetoffAllocation } from '../entities/netoff-allocation.entity';

export function toNetoffRecord(row: NetoffAllocation): NetoffAllocationRecord {
  return {
    id: row.id,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    targetType: row.targetType,
    targetId: row.targetId,
    pool: row.pool,
    amount: Number(row.amount),
    idempotencyKey: row.idempotencyKey,
    origin: row.origin,
    note: row.note,
    reversedAt: row.reversedAt,
    reversalOfId: row.reversalOfId,
  };
}

/** Chia lệnh INSERT để lô lớn không vượt giới hạn 65535 tham số của PostgreSQL. */
const INSERT_CHUNK = 500;

const SUM_SQL = (groupBy: string, where: string) => `
SELECT ${groupBy} AS key, sum(amount)::float8 AS total
  FROM finance_netoff_allocations
 WHERE ${where} AND reversed_at IS NULL AND reversal_of_id IS NULL
 GROUP BY 1`;

/** Sổ cấn trừ V2: chỉ thêm dòng; đảo = đánh dấu dòng gốc và thêm dòng đảo. */
@Injectable()
export class NetoffLedgerAdapter implements NetoffLedgerPort {
  async findByIds(
    manager: EntityManager,
    ids: string[],
  ): Promise<NetoffAllocationRecord[]> {
    if (!ids.length) return [];
    const rows = await manager.find(NetoffAllocation, {
      where: { id: In(ids) },
    });
    return rows.map(toNetoffRecord);
  }

  async findByKeys(
    manager: EntityManager,
    keys: string[],
  ): Promise<NetoffAllocationRecord[]> {
    if (!keys.length) return [];
    const rows = await manager.find(NetoffAllocation, {
      where: { idempotencyKey: In(keys) },
    });
    return rows.map(toNetoffRecord);
  }

  async usedBySource(
    manager: EntityManager,
    sourceType: string,
    sourceIds: string[],
  ): Promise<Map<string, number>> {
    if (!sourceIds.length) return new Map();
    return this.sum(
      manager,
      SUM_SQL(
        `source_id::text || '|' || pool`,
        'source_type = $1 AND source_id = ANY($2::uuid[])',
      ),
      [sourceType, sourceIds],
    );
  }

  async usedByTarget(
    manager: EntityManager,
    targetType: string,
    targetIds: string[],
  ): Promise<Map<string, number>> {
    if (!targetIds.length) return new Map();
    return this.sum(
      manager,
      SUM_SQL(
        'target_id::text',
        'target_type = $1 AND target_id = ANY($2::uuid[])',
      ),
      [targetType, targetIds],
    );
  }

  async apply(
    manager: EntityManager,
    rows: NetoffNewAllocation[],
  ): Promise<NetoffAllocationRecord[]> {
    const saved = await manager.save(
      NetoffAllocation,
      rows.map((row) =>
        manager.create(NetoffAllocation, {
          ...row,
          amount: row.amount.toFixed(2),
          origin: 'NATIVE',
          mirroredAt: new Date(),
        }),
      ),
      { chunk: INSERT_CHUNK },
    );
    return saved.map(toNetoffRecord);
  }

  async reverse(
    manager: EntityManager,
    ids: string[],
    meta: { actorId: string | null; reason: string | null },
  ): Promise<void> {
    if (!ids.length) return;
    const originals = await manager.find(NetoffAllocation, {
      where: { id: In(ids) },
    });
    const now = new Date();
    await manager.update(
      NetoffAllocation,
      { id: In(ids) },
      { reversedAt: now, reverseReason: meta.reason },
    );
    await manager.save(
      NetoffAllocation,
      originals.map((row) =>
        manager.create(NetoffAllocation, {
          sourceType: row.sourceType,
          sourceId: row.sourceId,
          targetType: row.targetType,
          targetId: row.targetId,
          pool: row.pool,
          amount: row.amount,
          idempotencyKey: `reverse:${row.id}`,
          reversalOfId: row.id,
          reverseReason: meta.reason,
          origin: row.origin,
          actorId: meta.actorId,
        }),
      ),
      { chunk: INSERT_CHUNK },
    );
  }

  private async sum(
    manager: EntityManager,
    sql: string,
    params: unknown[],
  ): Promise<Map<string, number>> {
    const rows = (await manager.query(sql, params)) as {
      key: string;
      total: number | string;
    }[];
    return new Map(rows.map((r) => [r.key, Number(r.total)]));
  }
}

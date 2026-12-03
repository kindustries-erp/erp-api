import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';

import type { KgaraOperatingExpense } from '@/kgara-api-core/entities/kgara_operating_expense.entity';
import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';
import {
  OpexRecurrenceType,
  OpexSource,
} from '../entities/operating-expense-garage.enums';
import {
  applyRange,
  LegacyOpexReader,
  OpexPeriodRange,
} from '../legacy-source/legacy-opex.reader';
import { resolveCostGroup } from '../rules/cost-group.rules';
import { periodStartOf } from '../rules/recurrence.rules';

/** Chi nhánh mặc định của opex garage V1 (V1 không có cột chi nhánh; garage hiện chỉ chạy ở Phổ Quang). */
export const OPEX_DEFAULT_BRANCH_CODE = 'PQ';
const PAGE_SIZE = 500;

export interface OpexSyncResult {
  upserted: number;
  deleted: number;
}

/** Số tiền V1 (numeric, TypeORM trả chuỗi) → chuỗi 2 chữ số thập phân. */
export function toMoney(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : '0.00';
}

/**
 * Dựng dòng V2 từ dòng V1, giữ nguyên id. Hàm thuần.
 * `branchIds`: giữ chi nhánh đã gán ở V2 nếu có (V1 không có cột này), chưa có thì chi nhánh mặc định.
 */
export function toProjectedRow(
  v1: KgaraOperatingExpense,
  current: Pick<OperatingExpenseGarage, 'branchIds' | 'extraData'> | undefined,
  defaultBranchIds: string[],
): Partial<OperatingExpenseGarage> {
  const branchIds = current?.branchIds?.length
    ? current.branchIds
    : defaultBranchIds;
  return {
    id: v1.id,
    periodYear: Number(v1.periodYear),
    periodMonth: Number(v1.periodMonth),
    periodStart: periodStartOf({
      year: Number(v1.periodYear),
      month: Number(v1.periodMonth),
    }),
    categoryKey: v1.categoryKey,
    categoryName: v1.categoryName,
    costGroup: resolveCostGroup(v1.categoryKey),
    amount: toMoney(v1.amount),
    ojAmount: toMoney(v1.ojAmount),
    note: v1.note ?? null,
    recurrenceType: (v1.recurrenceType as OpexRecurrenceType) ?? null,
    recurrenceUntilYear: v1.recurrenceUntilYear ?? null,
    recurrenceUntilMonth: v1.recurrenceUntilMonth ?? null,
    recurrenceAnchorId: v1.recurrenceAnchorId ?? null,
    source: OpexSource.KGARA_V1,
    sourceCashflowVoucherId: v1.sourceCashflowVoucherId ?? null,
    branchIds: [...branchIds],
    createdBy: v1.createdBy ?? null,
    extraData: current?.extraData ?? {},
    createdAt: v1.createdAt,
    updatedAt: v1.updatedAt,
    isDeleted: false,
  };
}

/**
 * Chiều V1 → V2 cho opex garage: V1 vẫn là nơi nhập trong giai đoạn kiểm thử, service này chiếu sang
 * `operating_expenses_garage` SAU khi V1 commit. Idempotent theo id; V1 mất dòng thì V2 xóa mềm.
 * Không đụng dòng `NATIVE`.
 */
@Injectable()
export class OperatingExpenseGarageProjectorService {
  private readonly logger = new Logger(
    OperatingExpenseGarageProjectorService.name,
  );

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Chiếu các id V1 vừa ghi; id không còn ở V1 thì xóa mềm ở V2. */
  projectIds(ids: string[]): Promise<OpexSyncResult> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return Promise.resolve({ upserted: 0, deleted: 0 });
    return this.dataSource.transaction(async (manager) => {
      const rows = await new LegacyOpexReader(manager).findByIds(unique);
      const upserted = await this.upsert(manager, rows);
      const found = new Set(rows.map((r) => r.id));
      const deleted = await this.softDelete(
        manager,
        unique.filter((id) => !found.has(id)),
      );
      return { upserted, deleted };
    });
  }

  /** Chiếu mọi dòng V1 sinh từ một phiếu chi; dòng V2 của phiếu mà V1 không còn thì xóa mềm. */
  projectByVoucher(voucherId: string): Promise<OpexSyncResult> {
    return this.dataSource.transaction(async (manager) => {
      const rows = await new LegacyOpexReader(manager).findByVoucher(voucherId);
      const upserted = await this.upsert(manager, rows);
      const keep = rows.map((r) => r.id);
      const stale = await manager
        .getRepository(OperatingExpenseGarage)
        .createQueryBuilder('o')
        .select('o.id', 'id')
        .where('o.sourceCashflowVoucherId = :voucherId', { voucherId })
        .andWhere('o.source = :source', { source: OpexSource.KGARA_V1 })
        .andWhere('o.isDeleted = false')
        .getRawMany<{ id: string }>();
      const deleted = await this.softDelete(
        manager,
        stale.map((r) => r.id).filter((id) => !keep.includes(id)),
      );
      return { upserted, deleted };
    });
  }

  /** V1 vừa xóa cứng các id này. */
  removeIds(ids: string[]): Promise<OpexSyncResult> {
    return this.dataSource.transaction(async (manager) => ({
      upserted: 0,
      deleted: await this.softDelete(manager, ids),
    }));
  }

  /**
   * Đồng bộ lại toàn bộ (hoặc một khoảng kỳ): chiếu mọi dòng V1, xóa mềm dòng `KGARA_V1` mà V1 không còn.
   * Dùng cho backfill, `POST /sync` và đối soát bù các lần V1 ghi không qua hook.
   * `dryRun`: chỉ đếm, rollback ở cuối.
   */
  async syncAll(
    range: OpexPeriodRange = {},
    dryRun = false,
  ): Promise<OpexSyncResult> {
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const manager = runner.manager;
      const reader = new LegacyOpexReader(manager);
      const seen = new Set<string>();
      let upserted = 0;
      let afterId: string | null = null;
      for (;;) {
        const page = await reader.findPage(range, afterId, PAGE_SIZE);
        if (!page.length) break;
        upserted += await this.upsert(manager, page);
        page.forEach((r) => seen.add(r.id));
        afterId = page[page.length - 1].id;
      }
      const qb = manager
        .getRepository(OperatingExpenseGarage)
        .createQueryBuilder('o')
        .select('o.id', 'id')
        .where('o.source = :source', { source: OpexSource.KGARA_V1 })
        .andWhere('o.isDeleted = false');
      applyRange(qb, range, 'o');
      const v2Ids = await qb.getRawMany<{ id: string }>();
      const deleted = await this.softDelete(
        manager,
        v2Ids.map((r) => r.id).filter((id) => !seen.has(id)),
      );
      if (dryRun) await runner.rollbackTransaction();
      else await runner.commitTransaction();
      return { upserted, deleted };
    } catch (error) {
      await runner.rollbackTransaction();
      throw error;
    } finally {
      await runner.release();
    }
  }

  private async upsert(
    manager: EntityManager,
    rows: KgaraOperatingExpense[],
  ): Promise<number> {
    if (!rows.length) return 0;
    const repo = manager.getRepository(OperatingExpenseGarage);
    const existing = await repo
      .createQueryBuilder('o')
      .select(['o.id', 'o.branchIds', 'o.extraData', 'o.source'])
      .where('o.id IN (:...ids)', { ids: rows.map((r) => r.id) })
      .getMany();
    const byId = new Map(existing.map((e) => [e.id, e]));
    const native = existing.filter((e) => e.source === OpexSource.NATIVE);
    if (native.length) {
      // Trùng id với dòng NATIVE gần như không thể (uuid); gặp thì bỏ qua, không ghi đè dữ liệu V2.
      this.logger.warn(
        `Bỏ qua ${native.length} dòng V1 trùng id với dòng NATIVE`,
      );
    }
    const defaultBranchIds = await this.defaultBranchIds(manager);
    const projected = rows
      .filter((r) => byId.get(r.id)?.source !== OpexSource.NATIVE)
      .map((r) => toProjectedRow(r, byId.get(r.id), defaultBranchIds));
    if (projected.length) {
      await repo.upsert(
        projected as QueryDeepPartialEntity<OperatingExpenseGarage>[],
        {
          conflictPaths: ['id'],
          skipUpdateIfNoValuesChanged: false,
        },
      );
    }
    return projected.length;
  }

  private async softDelete(
    manager: EntityManager,
    ids: string[],
  ): Promise<number> {
    if (!ids.length) return 0;
    const result = await manager
      .getRepository(OperatingExpenseGarage)
      .createQueryBuilder()
      .update()
      .set({ isDeleted: true })
      .where('id IN (:...ids)', { ids })
      .andWhere('source = :source', { source: OpexSource.KGARA_V1 })
      .andWhere('is_deleted = false')
      .execute();
    return result.affected ?? 0;
  }

  private async defaultBranchIds(manager: EntityManager): Promise<string[]> {
    const rows: Array<{ id: string }> = await manager.query(
      'SELECT id FROM branches_management WHERE code = $1 AND is_deleted = false LIMIT 1',
      [OPEX_DEFAULT_BRANCH_CODE],
    );
    return rows.map((r) => r.id);
  }
}

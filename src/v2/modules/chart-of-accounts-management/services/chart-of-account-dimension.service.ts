import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import {
  findSplitLeaves,
  planChildren,
  type ChildAccountPlan,
  type DimensionBranch,
} from '@/v2/core/data/chart-of-accounts';
import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import { ChartOfAccount } from '../entities/chart-of-account.entity';
import { LegacyChartOfAccountMirrorService } from '../legacy/legacy-chart-of-account-mirror.service';

export interface GenerateChildrenResult {
  items: ChartOfAccount[];
  created: number;
  skippedExisting: number;
}

/** Khóa tuần tự hóa mọi lệnh ghi danh mục tài khoản (dùng chung với command service). */
export const CHART_OF_ACCOUNTS_LOCK_KEY = 'chart_of_accounts_management';

/**
 * Sinh tài khoản con `<gốc><XX><Y>` cho mọi tài khoản lá dưới một tài khoản
 * đã bật tách. Một transaction, khóa tài khoản mẹ, chạy lại không sinh trùng.
 */
@Injectable()
export class ChartOfAccountDimensionService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly mirror: LegacyChartOfAccountMirrorService,
  ) {}

  generateChildren(
    id: string,
    branchIds?: string[],
  ): Promise<GenerateChildrenResult> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        CHART_OF_ACCOUNTS_LOCK_KEY,
      ]);
      const repo = manager.getRepository(ChartOfAccount);
      const root = await repo.findOne({
        where: { id, isDeleted: false },
        lock: { mode: 'pessimistic_write' },
      });
      if (!root) throw new NotFoundException('Tài khoản kế toán không tồn tại');
      if (root.baseAccountId) {
        throw new BadRequestException(
          'Tài khoản con theo chi nhánh không tách tiếp được',
        );
      }
      if (!root.isSplit) {
        throw new BadRequestException(
          'Tài khoản chưa bật tách theo chi nhánh và hóa đơn',
        );
      }

      const branches = await this.loadBranches(manager, branchIds);
      // Lấy cả dòng đã xóa mềm: mã tài khoản unique toàn phần.
      const all = await repo.find();
      const live = all.filter((a) => !a.isDeleted);
      const leaves = findSplitLeaves(id, live);
      await this.restoreChildren(manager, leaves, branches, all, live);
      const plan = this.plan(leaves, branches, live, all);
      if (plan.conflicts.length) {
        throw new ConflictException(
          `Mã tài khoản con đã được dùng cho tài khoản khác: ${plan.conflicts.join(', ')}`,
        );
      }

      const items: ChartOfAccount[] = [];
      for (const child of plan.toCreate) {
        const saved = await repo.save(
          repo.create({
            ...child,
            parentId: child.baseAccountId,
            description: null,
            isActive: true,
            isSplit: false,
            isPostable: true,
            extraData: {},
            isDeleted: false,
          }),
        );
        await this.mirror.mirror(manager, saved);
        items.push(saved);
      }

      // Lá gốc đã có con: không hạch toán thẳng nữa.
      const hasChildren = new Set(
        [...live, ...items]
          .filter((a) => a.baseAccountId)
          .map((a) => a.baseAccountId as string),
      );
      for (const leaf of leaves) {
        if (!hasChildren.has(leaf.id)) continue;
        if (leaf.isSplit && !leaf.isPostable) continue;
        leaf.isSplit = true;
        leaf.isPostable = false;
        await repo.save(leaf);
      }

      return {
        items,
        created: items.length,
        skippedExisting: plan.skippedExisting,
      };
    });
  }

  /**
   * Tài khoản con cũ của đúng tổ hợp (lá, chi nhánh, Y) và đúng mã: bật lại
   * thay vì sinh mới (trường hợp đã tắt tách hoặc đã xóa mềm rồi bật lại).
   */
  private async restoreChildren(
    manager: EntityManager,
    leaves: ChartOfAccount[],
    branches: DimensionBranch[],
    all: ChartOfAccount[],
    live: ChartOfAccount[],
  ): Promise<void> {
    const leafCode = new Map(leaves.map((l) => [l.id, l.accountCode]));
    const branchNo = new Map(branches.map((b) => [b.id, b.branchNo]));
    for (const row of all) {
      if (!row.baseAccountId || !row.branchId || row.invoiceFlag == null) {
        continue;
      }
      if (!row.isDeleted && row.isActive) continue;
      const code = leafCode.get(row.baseAccountId);
      const no = branchNo.get(row.branchId);
      if (!code || !no) continue;
      if (row.accountCode !== `${code}${no}${row.invoiceFlag}`) continue;
      if (row.isDeleted) live.push(row);
      row.isDeleted = false;
      row.isActive = true;
      const saved = await manager.getRepository(ChartOfAccount).save(row);
      await this.mirror.mirror(manager, saved);
    }
  }

  private plan(
    leaves: ChartOfAccount[],
    branches: DimensionBranch[],
    live: ChartOfAccount[],
    all: ChartOfAccount[],
  ): ChildAccountPlan {
    try {
      return planChildren(
        leaves,
        branches,
        live,
        new Set(all.map((a) => a.accountCode)),
      );
    } catch (error) {
      if (error instanceof RangeError) {
        throw new BadRequestException(error.message);
      }
      throw error;
    }
  }

  /** Chi nhánh đang hoạt động (hoặc đúng danh sách được chọn), bắt buộc có mã số. */
  private async loadBranches(
    manager: EntityManager,
    branchIds?: string[],
  ): Promise<DimensionBranch[]> {
    const ids = branchIds?.length ? [...new Set(branchIds)] : undefined;
    const rows = await manager.getRepository(BranchManagement).find({
      where: ids
        ? { id: In(ids), isDeleted: false }
        : { isDeleted: false, isActive: true },
      order: { code: 'ASC' },
    });
    if (ids && rows.length !== ids.length) {
      throw new BadRequestException('Có chi nhánh không tồn tại');
    }
    if (!rows.length) {
      throw new BadRequestException('Chưa có chi nhánh nào để sinh tài khoản');
    }
    const missing = rows.filter((b) => !b.branchNo).map((b) => b.code);
    if (missing.length) {
      throw new BadRequestException(
        `Chi nhánh chưa có mã số: ${missing.join(', ')}`,
      );
    }
    return rows.map((b) => ({
      id: b.id,
      code: b.code,
      branchNo: b.branchNo as string,
    }));
  }
}

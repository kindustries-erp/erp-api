import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import {
  addMonths,
  lastDayOf,
  monthOf,
  vnToday,
} from '../engines/period.engine';
import { FixedAsset } from '../entities/fixed-asset.entity';
import {
  FixedAssetRun,
  FixedAssetRunLine,
} from '../entities/fixed-asset-run.entity';
import { FIRST_PERIOD } from '../fixed-assets.constants';
import { lockBranches, viMonth } from '../helpers/asset-lock.helper';
import { computeCharges, loadShares } from '../helpers/run-charges.helper';

/** Chốt và bỏ chốt kỳ khấu hao, phân bổ của từng chi nhánh. */
@Injectable()
export class AssetRunService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly journal: JournalEntryCommandService,
    private readonly bus: FlowEventBus,
  ) {}

  /** Chốt một tháng. Hai người bấm cùng lúc: người sau chờ khóa rồi nhận báo đã chốt. */
  async post(
    month: string,
    branchId: string | undefined,
    actorId: string | null,
  ): Promise<{ id: string }> {
    if (!branchId) throw new BadRequestException('Hãy chọn chi nhánh để chốt');
    const period = assertPostablePeriod(month);
    const id = await this.dataSource.transaction(async (m) => {
      await lockBranches(m, [branchId]);
      const existing = await m.findOne(FixedAssetRun, {
        where: { branchId, period, isDeleted: false },
      });
      if (existing) {
        throw new ConflictException(`Tháng ${viMonth(period)} đã chốt`);
      }
      const assets = await m.find(FixedAsset, {
        where: { branchId, status: 'IN_USE', isDeleted: false },
        order: { assetCode: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      const shares = await loadShares(
        m,
        assets.map((a) => a.id),
      );
      const { charges, blocked } = computeCharges(assets, shares, period);
      if (blocked.length) {
        throw new ConflictException(
          `Còn tháng trước chưa chốt của ${blocked.length} tài sản: ${blocked.slice(0, 5).join(', ')}`,
        );
      }
      if (!charges.length) {
        throw new BadRequestException(
          'Tháng này không có tài sản nào phải khấu hao hoặc phân bổ',
        );
      }
      const cents = charges.reduce((s, c) => s + Math.round(c.amount * 100), 0);
      const run = await m.save(
        m.create(FixedAssetRun, {
          period,
          branchId,
          totalAmount: cents / 100,
          assetCount: charges.length,
          postedBy: actorId,
          postedAt: new Date(),
          isDeleted: false,
          extraData: {},
        }),
      );
      await m.save(
        FixedAssetRunLine,
        charges.map((c) =>
          m.create(FixedAssetRunLine, {
            runId: run.id,
            assetId: c.asset.id,
            period,
            amount: c.amount,
            accumulatedAfter: c.accumulatedAfter,
            invoiceFlag: c.asset.invoiceFlag,
            accumulatedAccountId: c.asset.accumulatedAccountId!,
            splits: c.splits,
            extraData: {},
          }),
        ),
        { chunk: 200 },
      );
      for (const { asset, accumulatedAfter } of charges) {
        asset.accumulated = accumulatedAfter;
        asset.chargedMonths += 1;
        asset.chargedThrough = period;
      }
      await m.save(
        FixedAsset,
        charges.map((c) => c.asset),
        { chunk: 200 },
      );
      return run.id;
    });
    await this.publish(id, actorId);
    return { id };
  }

  /** Bỏ chốt: chỉ tháng mới nhất, bút toán chưa duyệt, tài sản chưa có biến động từ tháng đó. */
  async reopen(
    id: string,
    reason: string,
    actorId: string | null,
  ): Promise<{ id: string }> {
    await this.dataSource.transaction(async (m) => {
      const found = await m.findOne(FixedAssetRun, {
        where: { id, isDeleted: false },
      });
      if (!found) throw new NotFoundException('Không tìm thấy kỳ đã chốt');
      await lockBranches(m, [found.branchId]);
      const run = await m.findOne(FixedAssetRun, {
        where: { id, isDeleted: false },
        lock: { mode: 'pessimistic_write' },
      });
      if (!run) throw new ConflictException('Kỳ này vừa được bỏ chốt');
      const lines = await m.find(FixedAssetRunLine, { where: { runId: id } });
      const assets = await m.find(FixedAsset, {
        where: { id: In(lines.map((l) => l.assetId)) },
        lock: { mode: 'pessimistic_write' },
      });
      await this.assertReopenable(m, run, assets);
      const byId = new Map(assets.map((a) => [a.id, a]));
      for (const line of lines) {
        const asset = byId.get(line.assetId)!;
        asset.accumulated =
          Math.round((asset.accumulated - line.amount) * 100) / 100;
        asset.chargedMonths -= 1;
        asset.chargedThrough =
          asset.startPeriod === run.period ? null : addMonths(run.period, -1);
      }
      await m.save(FixedAsset, assets, { chunk: 200 });
      await m.delete(FixedAssetRunLine, { runId: id });
      Object.assign(run, {
        isDeleted: true,
        reopenedBy: actorId,
        reopenedAt: new Date(),
        reopenReason: reason.trim(),
      });
      await m.save(run);
    });
    await this.publish(id, actorId);
    return { id };
  }

  private async assertReopenable(
    m: EntityManager,
    run: FixedAssetRun,
    assets: FixedAsset[],
  ): Promise<void> {
    const later = assets.filter((a) => a.chargedThrough !== run.period);
    const [newer] = (await m.query(
      `SELECT count(*)::int AS count FROM fixed_asset_runs_finance
        WHERE branch_id = $1 AND period > $2 AND is_deleted = false`,
      [run.branchId, run.period],
    )) as { count: number }[];
    if (later.length || newer?.count) {
      throw new ConflictException('Chỉ bỏ chốt được tháng mới nhất');
    }
    const moved: { code: string }[] = await m.query(
      `SELECT DISTINCT a.asset_code AS code FROM fixed_asset_movements_finance v
         JOIN fixed_assets_finance a ON a.id = v.asset_id
        WHERE v.asset_id = ANY($1::uuid[]) AND v.status = 'POSTED' AND v.movement_date > $2`,
      [assets.map((a) => a.id), lastDayOf(run.period)],
    );
    if (moved.length) {
      throw new ConflictException(
        `Tài sản ${moved.map((r) => r.code).join(', ')} đã có phiếu biến động sau tháng này, hãy hủy phiếu trước`,
      );
    }
    const status = await this.journal.liveStatus(
      m,
      'ASSET_DEPRECIATION',
      run.id,
    );
    if (status === 'POSTED') {
      throw new ConflictException(
        'Bút toán của kỳ đã duyệt, hãy hủy bút toán trên nhật ký chung trước',
      );
    }
  }

  private async publish(id: string, actorId: string | null): Promise<void> {
    await this.bus.publish([
      { type: 'DOCUMENT_CHANGED', scope: 'STOCK', ids: [id], actorId },
    ]);
  }
}

/** Nhận kỳ từ 01/2027 tới hết tháng sau. */
export function assertPostablePeriod(month: string, today = vnToday()): string {
  const period = `${month}-01`;
  if (period < FIRST_PERIOD) {
    throw new BadRequestException('Hệ thống tính khấu hao từ tháng 01/2027');
  }
  if (period > addMonths(monthOf(today), 1)) {
    throw new BadRequestException('Chưa tới tháng này, không chốt được');
  }
  return period;
}

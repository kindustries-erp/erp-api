import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { nextDocumentNo } from '@/common/numbering/document-numbering';
import { assertBranchExists } from '@/v2/core/platform/branches';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import type { CreateAssetMovementDto } from '../dto/asset-movement.dto';
import { monthOf } from '../engines/period.engine';
import { FixedAsset } from '../entities/fixed-asset.entity';
import { FixedAssetMovement } from '../entities/fixed-asset-movement.entity';
import { assertUsableAccounts } from '../helpers/asset-accounts.helper';
import { recordAssetEvents } from '../helpers/asset-events.helper';
import {
  assertNotTooFar,
  assertPeriodOpen,
  lockAsset,
  lockBranches,
} from '../helpers/asset-lock.helper';
import {
  assertChargedBefore,
  planMovement,
  snapshotOf,
} from '../helpers/movement-plan';

const PREFIX = {
  TRANSFER: 'DCTS',
  ADJUST: 'DGTS',
  DISPOSAL: 'TLTS',
  LOSS: 'MTTS',
} as const;

/** Phiếu biến động có hiệu lực ngay; sai thì hủy phiếu mới nhất để trả thẻ về trạng thái cũ. */
@Injectable()
export class AssetMovementService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly journal: JournalEntryCommandService,
    private readonly bus: FlowEventBus,
  ) {}

  async create(
    assetId: string,
    dto: CreateAssetMovementDto,
    actorId: string | null,
  ): Promise<{ id: string }> {
    const day = dto.movementDate.slice(0, 10);
    assertNotTooFar(day);
    const id = await this.dataSource.transaction(async (m) => {
      const toBranchId =
        dto.movementType === 'TRANSFER' ? dto.toBranchId : undefined;
      if (toBranchId) await assertBranchExists(m, toBranchId);
      const seen = await m.findOne(FixedAsset, {
        where: { id: assetId, isDeleted: false },
      });
      if (!seen) throw new NotFoundException('Không tìm thấy tài sản');
      await lockBranches(m, [seen.branchId, toBranchId]);
      const asset = await lockAsset(m, assetId);
      if (asset.branchId !== seen.branchId) {
        throw new ConflictException(
          'Tài sản vừa được điều chuyển, hãy tải lại',
        );
      }
      const changes = planMovement(asset, dto);
      const moved = !!changes.branchId && changes.branchId !== asset.branchId;
      await this.assertDate(m, asset, day);
      // Đổi người giữ trong chi nhánh không đụng số liệu nên không xét kỳ.
      if (asset.status === 'IN_USE' && (moved || !changes.branchId)) {
        assertChargedBefore(asset, day);
        await assertPeriodOpen(m, asset.branchId, monthOf(day));
        if (moved) await assertPeriodOpen(m, changes.branchId!, monthOf(day));
      }
      await assertUsableAccounts(m, [dto.offsetAccountId]);
      const movement = await m.save(
        m.create(FixedAssetMovement, {
          movementNo: await nextDocumentNo(
            m,
            FixedAssetMovement,
            'movementNo',
            PREFIX[dto.movementType],
            day,
          ),
          movementType: dto.movementType,
          movementDate: day,
          assetId,
          branchId: asset.branchId,
          toBranchId: changes.branchId ?? null,
          originalCost: asset.originalCost,
          accumulated: asset.accumulated,
          delta: dto.movementType === 'ADJUST' ? (dto.delta ?? 0) : 0,
          offsetAccountId: dto.offsetAccountId ?? null,
          reason: dto.reason.trim(),
          before: snapshotOf(asset, changes) as Record<string, unknown>,
          status: 'POSTED',
          isDeleted: false,
          createdBy: actorId,
          extraData: {},
        }),
      );
      await m.save(Object.assign(asset, changes));
      await recordAssetEvents(m, [
        {
          assetId,
          eventType: dto.movementType,
          eventDate: day,
          actorId,
          note: `${movement.movementNo}: ${movement.reason}`,
        },
      ]);
      return movement.id;
    });
    await this.publish(id, actorId);
    return { id };
  }

  async cancel(
    id: string,
    reason: string,
    actorId: string | null,
  ): Promise<{ id: string }> {
    await this.dataSource.transaction(async (m) => {
      const seen = await m.findOne(FixedAssetMovement, { where: { id } });
      if (!seen) throw new NotFoundException('Không tìm thấy phiếu');
      await lockBranches(m, [seen.branchId, seen.toBranchId]);
      const asset = await lockAsset(m, seen.assetId);
      const movement = await m.findOne(FixedAssetMovement, {
        where: { id, status: 'POSTED' },
        lock: { mode: 'pessimistic_write' },
      });
      if (!movement) throw new ConflictException('Phiếu đã hủy');
      await this.assertCancellable(m, movement, asset);
      await m.save(Object.assign(asset, movement.before));
      await m.save(
        Object.assign(movement, {
          status: 'CANCELLED',
          cancelledBy: actorId,
          cancelledAt: new Date(),
          cancelReason: reason.trim(),
        }),
      );
      await recordAssetEvents(m, [
        {
          assetId: asset.id,
          eventType: 'MOVEMENT_CANCELLED',
          eventDate: movement.movementDate,
          actorId,
          note: `${movement.movementNo}: ${reason.trim()}`,
        },
      ]);
    });
    await this.publish(id, actorId);
    return { id };
  }

  /** Ngày phiếu không trước ngày nhận, ngày dùng hoặc phiếu gần nhất của tài sản. */
  private async assertDate(m: EntityManager, asset: FixedAsset, day: string) {
    const [last] = (await m.query(
      `SELECT to_char(greatest(
          (SELECT max(movement_date) FROM fixed_asset_movements_finance WHERE asset_id = $1 AND status = 'POSTED'),
          (SELECT (accepted_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date FROM proc_order_acceptances_erp WHERE id = $2),
          $3::date, CASE WHEN $4 THEN DATE '2027-01-01' END), 'YYYY-MM-DD') AS day`,
      [
        asset.id,
        asset.acceptanceId,
        asset.inUseDate,
        asset.sourceType === 'OPENING',
      ],
    )) as { day: string | null }[];
    if (last?.day && day < last.day) {
      const [y, mo, d] = last.day.split('-');
      throw new BadRequestException(
        `Ngày phiếu phải từ ${d}/${mo}/${y} trở đi`,
      );
    }
  }

  private async assertCancellable(
    m: EntityManager,
    movement: FixedAssetMovement,
    asset: FixedAsset,
  ): Promise<void> {
    const [row] = (await m.query(
      `SELECT (SELECT count(*)::int FROM fixed_asset_movements_finance
                WHERE asset_id = $1 AND status = 'POSTED' AND id <> $4 AND created_at > $2) AS newer,
              (SELECT count(*)::int FROM fixed_asset_run_lines_finance
                WHERE asset_id = $1 AND period >= $3) AS charged`,
      [
        asset.id,
        movement.createdAt,
        monthOf(movement.movementDate),
        movement.id,
      ],
    )) as { newer: number; charged: number }[];
    if (row.newer) {
      throw new ConflictException('Chỉ hủy được phiếu mới nhất của tài sản');
    }
    // Đổi người giữ trong chi nhánh không đụng số liệu; tài sản đang tính khấu hao thì tháng đó phải còn mở.
    const sameBranch = movement.toBranchId === movement.branchId;
    if (!sameBranch && row.charged) {
      throw new ConflictException(
        'Tài sản đã khấu hao từ tháng của phiếu, hãy bỏ chốt trước',
      );
    }
    if (!sameBranch && asset.status !== 'DRAFT') {
      await assertPeriodOpen(
        m,
        movement.branchId,
        monthOf(movement.movementDate),
      );
    }
    if (
      (await this.journal.liveStatus(m, 'ASSET_MOVEMENT', movement.id)) ===
      'POSTED'
    ) {
      throw new ConflictException(
        'Bút toán của phiếu đã duyệt, hãy hủy bút toán trên nhật ký chung trước',
      );
    }
  }

  private async publish(id: string, actorId: string | null): Promise<void> {
    await this.bus.publish([
      { type: 'DOCUMENT_CHANGED', scope: 'STOCK', ids: [id], actorId },
    ]);
  }
}

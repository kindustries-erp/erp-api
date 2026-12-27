import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { assertBranchIdsExist } from '@/v2/core/platform/branches';
import type {
  AllocationDto,
  PutInUseDto,
  UpdateFixedAssetDto,
} from '../dto/fixed-asset.dto';
import { allocationError } from '../engines/cost-split.engine';
import { laterOf, monthOf, vnToday } from '../engines/period.engine';
import { monthlyAmountOf } from '../engines/straight-line.engine';
import { FixedAsset } from '../entities/fixed-asset.entity';
import { FixedAssetAllocation } from '../entities/fixed-asset-allocation.entity';
import { FixedAssetCategory } from '../entities/fixed-asset-category.entity';
import { FIRST_PERIOD } from '../fixed-assets.constants';
import { assertUsableAccounts } from '../helpers/asset-accounts.helper';
import { recordAssetEvents } from '../helpers/asset-events.helper';
import {
  assertNotTooFar,
  assertPeriodOpen,
  lockAsset,
  lockBranches,
} from '../helpers/asset-lock.helper';

const DESCRIPTIVE = [
  'name',
  'holderEmployeeId',
  'holderName',
  'location',
  'serialNo',
  'note',
] as const;

const cleanText = (value: unknown) =>
  typeof value === 'string' ? value.trim() || null : (value ?? null);

/** Vòng đời thẻ trước khi khấu hao: sửa thông tin, đưa vào dùng, trả về nháp, xóa số đầu kỳ. */
@Injectable()
export class FixedAssetCommandService {
  constructor(private readonly dataSource: DataSource) {}

  async update(
    id: string,
    dto: UpdateFixedAssetDto,
    actorId: string | null,
  ): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const asset = await lockAsset(m, id);
      if (asset.status === 'DISPOSED') {
        throw new ConflictException('Tài sản đã thanh lý, không sửa được');
      }
      const holderBefore = asset.holderName;
      await this.applyDetails(m, asset, dto, actorId);
      await m.save(asset);
      if (asset.status === 'IN_USE' && holderBefore !== asset.holderName) {
        await recordAssetEvents(m, [
          {
            assetId: id,
            eventType: 'HOLDER_CHANGED',
            eventDate: vnToday(),
            actorId,
            note: `${holderBefore ?? '(trống)'} → ${asset.holderName ?? '(trống)'}`,
          },
        ]);
      }
    });
  }

  /** Đưa thẻ nháp vào dùng. Tháng đưa vào dùng tính tròn; trước 01/2027 thì bắt đầu tính từ 01/2027. */
  async putInUse(
    id: string,
    dto: PutInUseDto,
    actorId: string | null,
  ): Promise<void> {
    const inUseDate = dto.inUseDate.slice(0, 10);
    assertNotTooFar(inUseDate);
    await this.dataSource.transaction(async (m) => {
      const { branchId } = await lockAsset(m, id);
      await lockBranches(m, [branchId]);
      const asset = await lockAsset(m, id);
      if (asset.status !== 'DRAFT') {
        throw new ConflictException('Chỉ đưa vào dùng được thẻ nháp');
      }
      const category = await requireCategory(m, dto.categoryId, asset);
      const startPeriod = laterOf(monthOf(inUseDate), FIRST_PERIOD);
      await assertPeriodOpen(m, asset.branchId, startPeriod);
      Object.assign(asset, {
        categoryId: category.id,
        months: dto.months,
        inUseDate,
        startPeriod,
        monthlyAmount: monthlyAmountOf(asset.originalCost, dto.months),
        accumulatedAccountId:
          asset.assetClass === 'TOOL'
            ? asset.assetAccountId
            : (category.accumulatedAccountId ?? asset.accumulatedAccountId),
        expenseAccountId:
          dto.expenseAccountId ??
          category.expenseAccountId ??
          asset.expenseAccountId,
      });
      if (
        !asset.assetAccountId ||
        !asset.accumulatedAccountId ||
        !asset.expenseAccountId
      ) {
        throw new BadRequestException(
          'Hệ thống tài khoản thiếu TK 211, 214, 242 hoặc TK chi phí của nhóm tài sản',
        );
      }
      await this.applyDetails(m, asset, dto, actorId, true);
      asset.status = 'IN_USE';
      await m.save(asset);
      await recordAssetEvents(m, [
        { assetId: id, eventType: 'IN_USE', eventDate: inUseDate, actorId },
      ]);
    });
  }

  /** Trả thẻ mua về nháp khi chưa khấu hao và chưa có biến động. */
  async backToDraft(id: string, actorId: string | null): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const asset = await lockAsset(m, id);
      if (asset.status !== 'IN_USE' || asset.sourceType !== 'PURCHASE') {
        throw new ConflictException(
          'Chỉ trả về nháp được tài sản mua đang sử dụng',
        );
      }
      await assertUntouched(m, asset);
      Object.assign(asset, {
        status: 'DRAFT',
        inUseDate: null,
        startPeriod: null,
        monthlyAmount: 0,
      });
      await m.save(asset);
      await recordAssetEvents(m, [
        {
          assetId: id,
          eventType: 'BACK_TO_DRAFT',
          eventDate: vnToday(),
          actorId,
        },
      ]);
    });
  }

  /** Xóa thẻ đầu kỳ nhập nhầm. Thẻ mua chỉ bỏ được bằng cách hủy lần nhận trên đơn mua. */
  async removeOpening(id: string): Promise<{ id: string }> {
    await this.dataSource.transaction(async (m) => {
      const asset = await lockAsset(m, id);
      if (asset.sourceType !== 'OPENING') {
        throw new ConflictException(
          'Tài sản mua từ đơn mua: hãy hủy lần nhận trên đơn mua',
        );
      }
      await assertUntouched(m, asset);
      await m.save(Object.assign(asset, { isDeleted: true }));
    });
    return { id };
  }

  /** Ghi phần mô tả, tài khoản chi phí và tỷ lệ chia. Đổi có hiệu lực từ kỳ chưa chốt kế tiếp. */
  async applyDetails(
    m: EntityManager,
    asset: FixedAsset,
    dto: UpdateFixedAssetDto,
    actorId: string | null,
    silent = false,
  ): Promise<void> {
    for (const key of DESCRIPTIVE) {
      if (dto[key] === undefined) continue;
      if (key === 'name') asset.name = String(dto.name).trim();
      else Object.assign(asset, { [key]: cleanText(dto[key]) });
    }
    if (dto.holderEmployeeId) {
      const [employee] = (await m.query(
        'SELECT full_name FROM employees_management WHERE id = $1 AND is_deleted = false',
        [dto.holderEmployeeId],
      )) as { full_name: string }[];
      if (!employee) throw new BadRequestException('Nhân viên không tồn tại');
      asset.holderName = employee.full_name;
    }
    if (dto.expenseAccountId) {
      await assertUsableAccounts(m, [dto.expenseAccountId]);
      asset.expenseAccountId = dto.expenseAccountId;
    }
    if (dto.allocations === undefined) return;
    await this.replaceAllocations(m, asset.id, dto.allocations);
    if (silent) return;
    await recordAssetEvents(m, [
      {
        assetId: asset.id,
        eventType: 'ALLOCATION_CHANGED',
        eventDate: vnToday(),
        actorId,
        extraData: { allocations: dto.allocations },
      },
    ]);
  }

  private async replaceAllocations(
    m: EntityManager,
    assetId: string,
    rows: AllocationDto[],
  ): Promise<void> {
    const shares = rows.map((r) => ({
      branchId: r.branchId,
      expenseAccountId: r.expenseAccountId ?? null,
      percent: r.percent,
    }));
    const error = allocationError(shares);
    if (error) throw new BadRequestException(error);
    await assertBranchIdsExist(
      m,
      shares.map((s) => s.branchId),
    );
    await assertUsableAccounts(
      m,
      shares.map((s) => s.expenseAccountId),
    );
    await m.delete(FixedAssetAllocation, { assetId });
    if (!shares.length) return;
    await m.insert(
      FixedAssetAllocation,
      shares.map((s, sort) => ({ ...s, assetId, sort, extraData: {} })),
    );
  }
}

export async function requireCategory(
  m: EntityManager,
  id: string,
  asset?: Pick<FixedAsset, 'assetClass'>,
): Promise<FixedAssetCategory> {
  const category = await m.findOne(FixedAssetCategory, {
    where: { id, isDeleted: false, isActive: true },
  });
  if (!category) {
    throw new BadRequestException(
      'Nhóm tài sản không tồn tại hoặc đã ngừng dùng',
    );
  }
  if (asset && category.assetClass !== asset.assetClass) {
    throw new BadRequestException(
      'Nhóm khác loại với tài sản (tài sản cố định hoặc công cụ dụng cụ)',
    );
  }
  return category;
}

/** Chưa chốt kỳ nào và chưa có phiếu biến động, phiếu kiểm kê. */
async function assertUntouched(
  m: EntityManager,
  asset: FixedAsset,
): Promise<void> {
  if (asset.chargedThrough) {
    throw new ConflictException(
      'Tài sản đã khấu hao, hãy bỏ chốt các kỳ trước',
    );
  }
  const [row] = (await m.query(
    `SELECT (SELECT count(*)::int FROM fixed_asset_movements_finance WHERE asset_id = $1 AND status = 'POSTED')
          + (SELECT count(*)::int FROM fixed_asset_count_lines_finance l
               JOIN fixed_asset_counts_finance c ON c.id = l.count_id AND c.is_deleted = false
              WHERE l.asset_id = $1) AS count`,
    [asset.id],
  )) as { count: number }[];
  if (row?.count) {
    throw new ConflictException('Tài sản đã có phiếu biến động hoặc kiểm kê');
  }
}

import { BadRequestException, ConflictException } from '@nestjs/common';
import type { CreateAssetMovementDto } from '../dto/asset-movement.dto';
import { monthOf } from '../engines/period.engine';
import {
  isFullyCharged,
  monthlyAmountOf,
  nextPeriodOf,
} from '../engines/straight-line.engine';
import type { FixedAsset } from '../entities/fixed-asset.entity';
import { TOOL_MAX_MONTHS } from '../fixed-assets.constants';
import { viMonth } from './asset-lock.helper';

/** Phần của thẻ mà phiếu thay đổi; giá trị cũ của đúng các trường này được giữ để hủy phiếu. */
export type AssetChanges = Partial<
  Pick<
    FixedAsset,
    | 'branchId'
    | 'holderEmployeeId'
    | 'holderName'
    | 'location'
    | 'originalCost'
    | 'months'
    | 'monthlyAmount'
    | 'status'
    | 'disposedAt'
  >
>;

/** Trước tháng của phiếu phải trích đủ: phiếu ghi hao mòn tại thời điểm biến động. */
export function assertChargedBefore(asset: FixedAsset, day: string): void {
  const next = nextPeriodOf(asset);
  const month = monthOf(day);
  if (next && next < month) {
    throw new ConflictException(
      `Hãy chốt khấu hao từ tháng ${viMonth(next)} tới trước tháng ${viMonth(month)} rồi lập phiếu`,
    );
  }
  if (asset.chargedThrough && asset.chargedThrough >= month) {
    throw new ConflictException(
      `Tài sản đã khấu hao tháng ${viMonth(asset.chargedThrough)}, hãy chọn ngày ở tháng sau`,
    );
  }
}

function transferChanges(
  asset: FixedAsset,
  dto: CreateAssetMovementDto,
): AssetChanges {
  const toBranchId = dto.toBranchId ?? asset.branchId;
  const changes: AssetChanges = {
    branchId: toBranchId,
    holderEmployeeId: null,
    holderName: dto.holderName?.trim() || null,
    location: dto.location?.trim() || null,
  };
  if (
    toBranchId === asset.branchId &&
    changes.holderName === asset.holderName &&
    changes.location === asset.location
  ) {
    throw new BadRequestException(
      'Hãy chọn chi nhánh nhận, người giữ hoặc vị trí mới',
    );
  }
  return changes;
}

function adjustChanges(
  asset: FixedAsset,
  dto: CreateAssetMovementDto,
): AssetChanges {
  const delta = dto.delta ?? 0;
  const months = dto.months ?? asset.months;
  if (!delta && months === asset.months) {
    throw new BadRequestException('Hãy nhập phần tăng giảm hoặc số tháng mới');
  }
  if (asset.status === 'IN_USE' && isFullyCharged(asset)) {
    throw new ConflictException(
      'Tài sản đã trích hết giá trị, hãy ghi thẳng vào chi phí',
    );
  }
  const originalCost = Math.round((asset.originalCost + delta) * 100) / 100;
  if (originalCost <= 0 || originalCost < asset.accumulated) {
    throw new BadRequestException(
      'Giá gốc sau điều chỉnh phải lớn hơn 0 và không nhỏ hơn hao mòn đã trích',
    );
  }
  if (asset.assetClass === 'TOOL' && (dto.months ?? 0) > TOOL_MAX_MONTHS) {
    throw new BadRequestException(
      `Công cụ dụng cụ phân bổ tối đa ${TOOL_MAX_MONTHS} tháng`,
    );
  }
  const left = (months ?? 0) - asset.chargedMonths;
  if (asset.status === 'IN_USE' && left < 1) {
    throw new BadRequestException(
      'Tổng số tháng phải lớn hơn số tháng đã trích',
    );
  }
  return {
    originalCost,
    months,
    monthlyAmount:
      asset.status === 'IN_USE'
        ? monthlyAmountOf(originalCost - asset.accumulated, left)
        : 0,
  };
}

/** Trạng thái mới của thẻ theo loại phiếu; ném lỗi khi không hợp lệ. */
export function planMovement(
  asset: FixedAsset,
  dto: CreateAssetMovementDto,
): AssetChanges {
  if (asset.status === 'DISPOSED') {
    throw new ConflictException('Tài sản đã thanh lý hoặc báo mất');
  }
  if (asset.status === 'DRAFT' && dto.movementType !== 'ADJUST') {
    throw new ConflictException('Hãy đưa tài sản vào sử dụng trước');
  }
  if (dto.movementType === 'TRANSFER') return transferChanges(asset, dto);
  if (dto.movementType === 'ADJUST') return adjustChanges(asset, dto);
  return { status: 'DISPOSED', disposedAt: dto.movementDate.slice(0, 10) };
}

/** Giá trị cũ của các trường sắp đổi. */
export const snapshotOf = (
  asset: FixedAsset,
  changes: AssetChanges,
): AssetChanges =>
  Object.fromEntries(
    Object.keys(changes).map((key) => [key, asset[key as keyof FixedAsset]]),
  );

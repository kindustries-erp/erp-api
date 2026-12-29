import type {
  AssetCategoryResponseDto,
  FixedAssetResponseDto,
} from '../dto/fixed-asset-response.dto';
import { remainingOf } from '../engines/straight-line.engine';
import type { FixedAsset } from '../entities/fixed-asset.entity';
import type { FixedAssetCategory } from '../entities/fixed-asset-category.entity';
import { TOOL_MAX_MONTHS } from '../fixed-assets.constants';

export interface AssetLabels {
  categoryName: string | null;
  branchName: string | null;
  orderNo: string | null;
}

export function toFixedAssetResponse(
  a: FixedAsset,
  labels: AssetLabels = { categoryName: null, branchName: null, orderNo: null },
): FixedAssetResponseDto {
  return {
    id: a.id,
    assetCode: a.assetCode,
    name: a.name,
    assetClass: a.assetClass,
    categoryId: a.categoryId,
    categoryName: labels.categoryName,
    branchId: a.branchId,
    branchName: labels.branchName,
    invoiceFlag: a.invoiceFlag,
    status: a.status,
    sourceType: a.sourceType,
    orderId: a.orderId,
    orderNo: labels.orderNo,
    supplierName: a.supplierName,
    originalCost: a.originalCost,
    accumulated: a.accumulated,
    remaining: remainingOf(a),
    monthlyAmount: a.monthlyAmount,
    months: a.months,
    chargedMonths: a.chargedMonths,
    chargedThrough: a.chargedThrough,
    inUseDate: a.inUseDate,
    startPeriod: a.startPeriod,
    openingMonths: a.openingMonths,
    openingAccumulated: a.openingAccumulated,
    expenseAccountId: a.expenseAccountId,
    holderEmployeeId: a.holderEmployeeId,
    holderName: a.holderName,
    location: a.location,
    serialNo: a.serialNo,
    note: a.note,
    disposedAt: a.disposedAt,
    createdAt: a.createdAt,
  };
}

export const toAssetCategoryResponse = (
  c: FixedAssetCategory,
): AssetCategoryResponseDto => ({
  id: c.id,
  code: c.code,
  name: c.name,
  assetClass: c.assetClass,
  defaultMonths: c.defaultMonths,
  thresholdAmount: c.thresholdAmount,
  accumulatedAccountId: c.accumulatedAccountId,
  expenseAccountId: c.expenseAccountId,
  note: c.note,
  isActive: c.isActive,
});

/** Cảnh báo, không chặn: giá trị lệch ngưỡng của nhóm, CCDC phân bổ quá 36 tháng. */
export function assetWarnings(
  asset: Pick<FixedAsset, 'assetClass' | 'originalCost' | 'months'>,
  category: Pick<FixedAssetCategory, 'thresholdAmount'> | null,
): string[] {
  const threshold = category?.thresholdAmount ?? 0;
  const warnings: string[] = [];
  if (asset.assetClass === 'FIXED_ASSET' && asset.originalCost < threshold) {
    warnings.push('BELOW_THRESHOLD');
  }
  if (asset.assetClass === 'TOOL') {
    if (threshold > 0 && asset.originalCost >= threshold) {
      warnings.push('ABOVE_THRESHOLD');
    }
    if ((asset.months ?? 0) > TOOL_MAX_MONTHS) warnings.push('TOOL_TOO_LONG');
  }
  return warnings;
}

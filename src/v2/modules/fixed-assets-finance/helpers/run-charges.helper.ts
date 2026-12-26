import { type EntityManager, In } from 'typeorm';
import {
  type AllocationShare,
  type CostSplit,
  splitCost,
} from '../engines/cost-split.engine';
import { nextCharge, periodDue } from '../engines/straight-line.engine';
import type { FixedAsset } from '../entities/fixed-asset.entity';
import { FixedAssetAllocation } from '../entities/fixed-asset-allocation.entity';

export interface AssetCharge {
  asset: FixedAsset;
  amount: number;
  accumulatedAfter: number;
  splits: CostSplit[];
}

export async function loadShares(
  m: EntityManager,
  assetIds: string[],
): Promise<Map<string, AllocationShare[]>> {
  const map = new Map<string, AllocationShare[]>();
  if (!assetIds.length) return map;
  const rows = await m.find(FixedAssetAllocation, {
    where: { assetId: In(assetIds) },
    order: { sort: 'ASC' },
  });
  for (const row of rows) {
    map.set(row.assetId, [...(map.get(row.assetId) ?? []), row]);
  }
  return map;
}

/** Số trích của một tháng. `blocked` là mã tài sản còn tháng trước chưa chốt. */
export function computeCharges(
  assets: FixedAsset[],
  shares: Map<string, AllocationShare[]>,
  period: string,
): { charges: AssetCharge[]; blocked: string[] } {
  const charges: AssetCharge[] = [];
  const blocked: string[] = [];
  for (const asset of assets) {
    const due = periodDue(asset, period);
    if (due === 'MISSING_PRIOR') blocked.push(asset.assetCode);
    if (due !== 'DUE') continue;
    const amount = nextCharge(asset);
    charges.push({
      asset,
      amount,
      accumulatedAfter: Math.round((asset.accumulated + amount) * 100) / 100,
      splits: splitCost(
        amount,
        {
          branchId: asset.branchId,
          expenseAccountId: asset.expenseAccountId!,
        },
        shares.get(asset.id) ?? [],
      ),
    });
  }
  return { charges, blocked };
}

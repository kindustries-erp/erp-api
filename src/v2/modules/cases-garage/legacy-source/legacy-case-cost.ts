import type { EntityManager, FindOptionsWhere } from 'typeorm';
import type { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import { KgaraGrossProfit } from '@/kgara-api-core/entities/kgara_gross_profit.entity';
import { CaseStatus } from '../entities/case-garage.enums';
import {
  CaseGrossProfitSource,
  RawPayload,
  resolveSyncedResult,
} from '../rules/case-money.rules';

type CaseGrossProfitKey = Pick<
  KgaraCase,
  'hdPhieuDichVuId' | 'soChungTu' | 'branchExternalId'
>;

/** Lãi gộp của vụ việc: theo mã hồ sơ, hoặc số chứng từ cùng đơn vị KGara; lấy dòng mới nhất. */
export async function findLegacyGrossProfit(
  m: EntityManager,
  v1: CaseGrossProfitKey,
): Promise<KgaraGrossProfit | null> {
  const where: FindOptionsWhere<KgaraGrossProfit>[] = [];
  if (v1.hdPhieuDichVuId) where.push({ hdPhieuDichVuId: v1.hdPhieuDichVuId });
  if (v1.soChungTu) {
    where.push({
      vuViecCode: v1.soChungTu,
      branchExternalId: v1.branchExternalId as string,
    });
  }
  if (where.length === 0) return null;
  return m.findOne(KgaraGrossProfit, {
    where,
    order: { updatedAt: 'DESC' },
  });
}

export const toGrossProfitSource = (
  g: KgaraGrossProfit | null,
): CaseGrossProfitSource | null =>
  g && {
    revenue: g.doanhThu,
    cost: g.chiPhi,
    journalItems: (g.rawData as Record<string, unknown> | null)?.journal_items,
  };

/** Chi phí và field đã sửa đè đang lưu trên `cases_garage`. */
export interface StoredCaseCost {
  cost: string | number | null;
  overrides: Record<string, unknown> | null;
}

/**
 * Chi phí của phiếu đã hoàn thành, cùng số với danh sách phiếu V2: tính bằng `rules/` từ lãi gộp
 * (chiết khấu TK521 không phải chi phí). Tính lại thay vì đọc cột đã lưu để không phụ thuộc thứ tự
 * đồng bộ; riêng phiếu đã sửa đè chi phí hoặc trạng thái ở V2 thì lấy số đang lưu.
 */
export async function resolveLegacyCaseCost(
  m: EntityManager,
  v1: CaseGrossProfitKey & Pick<KgaraCase, 'rawData'>,
  stored: StoredCaseCost | null | undefined,
): Promise<number> {
  if (stored?.overrides?.cost || stored?.overrides?.status) {
    return Number(stored.cost ?? 0);
  }
  const result = resolveSyncedResult(
    CaseStatus.COMPLETED,
    v1.rawData as RawPayload,
    toGrossProfitSource(await findLegacyGrossProfit(m, v1)),
  );
  return result.cost ?? 0;
}

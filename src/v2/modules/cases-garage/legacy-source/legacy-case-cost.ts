import type { EntityManager, FindOptionsWhere } from 'typeorm';
import type { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import { KgaraGrossProfit } from '@/kgara-api-core/entities/kgara_gross_profit.entity';
import { CaseStatus } from '../entities/case-garage.enums';
import type { InternalPaymentQuote } from '../rules/internal-payment.rules';
import {
  generalCommissionInCost,
  getCaseCommissions,
  type LedgerCommissionSplit,
  resolveLedgerCommissionLines,
} from '../rules/case-commission.rules';
import {
  CaseGrossProfitSource,
  RawPayload,
  resolveSyncedResult,
  summarizeJournal,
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

/** Chi phí, HH chung và field đã sửa đè đang lưu trên `cases_garage`. */
export interface StoredCaseCost {
  cost: string | number | null;
  kgara_commission_amount: string | number | null;
  overrides: Record<string, unknown> | null;
  quote_detail?: InternalPaymentQuote | null;
}

export interface LegacyCasePayable {
  amount: number;
  /** Phần của `amount` đứng tên người nhận hoa hồng; null thì cả số đứng tên NCC. */
  commissionLines: LedgerCommissionSplit | null;
  /** Bút toán lãi gộp để tách phần NCC theo đối tác; null khi chi phí sửa đè hoặc không có lãi gộp. */
  journalItems: unknown;
}

/**
 * Số phải trả của phiếu đã hoàn thành, cùng số với danh sách phiếu V2: tính bằng `rules/` từ lãi gộp
 * (chiết khấu TK521 không phải chi phí; HH chung tạm không vào công nợ). Tính lại thay vì đọc cột đã
 * lưu để không phụ thuộc thứ tự đồng bộ; riêng phiếu đã sửa đè chi phí hoặc trạng thái ở V2 thì lấy
 * số đang lưu. Phiếu sửa đè chi phí không tách hoa hồng.
 */
export async function resolveLegacyCasePayable(
  m: EntityManager,
  v1: CaseGrossProfitKey & Pick<KgaraCase, 'rawData'>,
  stored: StoredCaseCost | null | undefined,
): Promise<LegacyCasePayable> {
  const generalInCost = generalCommissionInCost({
    kgaraCommissionAmount: stored?.kgara_commission_amount,
    overrides: stored?.overrides,
    quoteDetail: stored?.quote_detail,
  });
  if (stored?.overrides?.cost) {
    return {
      amount: Math.max(0, Number(stored.cost ?? 0) - generalInCost),
      commissionLines: null,
      journalItems: null,
    };
  }
  const raw = (v1.rawData ?? null) as RawPayload;
  const commissions = getCaseCommissions(CaseStatus.COMPLETED, raw);
  const source = toGrossProfitSource(await findLegacyGrossProfit(m, v1));
  const amount = stored?.overrides?.status
    ? Number(stored.cost ?? 0) - generalInCost
    : (resolveSyncedResult(CaseStatus.COMPLETED, raw, source).cost ?? 0) -
      commissions.general;
  const payable = Math.max(0, amount);
  return {
    amount: payable,
    commissionLines: resolveLedgerCommissionLines({
      commissions,
      account1543: summarizeJournal(source?.journalItems)?.commission ?? null,
      payable,
    }),
    journalItems: source?.journalItems ?? null,
  };
}

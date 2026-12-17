/**
 * Số tiền vụ việc V1 trả ra API, đã áp quy tắc hoa hồng. Luôn trả object mới: entity có thể được
 * lưu lại nên không được ghi số đã điều chỉnh vào đó (sẽ cộng HH chung hai lần).
 */
import {
  adjustRecordedCost,
  adjustRecordedProfit,
  CommissionCaseLike,
  getKgaraCommissions,
  KgaraCommissions,
} from '../utils/kgara-commission.util';
import { resolveStoredNetPayable } from '../utils/kgara-parser.util';
import { getCaseUnassignedDue } from './kgara-case-dues.helper';

type CaseMoney = CommissionCaseLike & {
  chiPhi?: number | null;
  loiNhuan?: number | null;
  tienCoThue?: number | null;
};

export function presentCaseMoney<T extends CaseMoney>(
  kase: T,
): T & { kgaraCommissions: KgaraCommissions; phaiThuChuaPhanBen: number } {
  const kgaraCommissions = getKgaraCommissions(kase);
  return {
    ...kase,
    chiPhi: adjustRecordedCost(kase.chiPhi, kgaraCommissions),
    loiNhuan: adjustRecordedProfit(kase.loiNhuan, kgaraCommissions),
    kgaraCommissions,
    phaiThuChuaPhanBen: getCaseUnassignedDue(
      kase,
      resolveStoredNetPayable(kase),
    ),
  } as T & {
    kgaraCommissions: KgaraCommissions;
    phaiThuChuaPhanBen: number;
  };
}

export interface GrossProfitMoneyView {
  DoanhThu?: number | string | null;
  DoanhThuThuan?: number;
  ChiPhi?: number | string | null;
  LoiNhuan?: number | string | null;
  BienLoiNhuan?: number | string | null;
  costBreakdown?: { totalCost: number };
}

/**
 * Áp lên object cuối cùng (sau khi đã trải `rawData` của KGara) để số gốc không ghi đè số đã tính.
 * Phiếu không có HH chung giữ nguyên mọi số.
 */
export function presentGrossProfitMoney<T extends GrossProfitMoneyView>(
  view: T,
  kase: CommissionCaseLike | null | undefined,
) {
  const kgaraCommissions = getKgaraCommissions(kase);
  const { general } = kgaraCommissions;
  const breakdown = view.costBreakdown && {
    ...view.costBreakdown,
    generalCommissionCost: general,
    totalCost: Number(view.costBreakdown.totalCost) + general,
  };
  const base = { ...view, costBreakdown: breakdown, kgaraCommissions };
  if (!general) return base;

  const profit = adjustRecordedProfit(
    Number(view.LoiNhuan) || 0,
    kgaraCommissions,
  );
  const revenue = Number(view.DoanhThuThuan ?? view.DoanhThu) || 0;
  return {
    ...base,
    ChiPhi: adjustRecordedCost(Number(view.ChiPhi) || 0, kgaraCommissions),
    LoiNhuan: profit,
    BienLoiNhuan:
      revenue > 0 ? Number(((profit / revenue) * 100).toFixed(1)) : 0,
  };
}

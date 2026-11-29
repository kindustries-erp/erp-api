import type { CaseServiceLineDto } from '../dto/case-service-line.dto';
import type { CaseStatus } from '../entities/case-garage.enums';
import type { CaseLineGarage } from '../entities/case-line-garage.entity';
import { recognizeResult, resolveCollection } from '../rules/case-money.rules';
import { isLineDeleted } from './case-override.helper';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const n = (v: number | string | null | undefined) => Number(v ?? 0) || 0;

type LineFields = Partial<CaseLineGarage>;

/** Tính thành tiền một dòng nhập tay từ DTO. Trả field entity (numeric dạng string). */
export function computeLineAmounts(dto: CaseServiceLineDto): LineFields {
  const hasQtyPrice = dto.quantity != null && dto.unitPrice != null;
  const base = hasQtyPrice
    ? n(dto.quantity) * n(dto.unitPrice)
    : n(dto.serviceAmount) + n(dto.partsAmount);
  const before = r2(base - n(dto.lineDiscountAmount) + n(dto.surchargeAmount));
  const withTax = r2(before * (1 + n(dto.taxRate) / 100));
  const isParts = dto.productTypeCode === 'PT';
  return {
    amountBeforeTax: before.toFixed(2),
    amountWithTax: withTax.toFixed(2),
    serviceAmount: (dto.serviceAmount ?? (isParts ? 0 : before)).toFixed(2),
    partsAmount: (dto.partsAmount ?? (isParts ? before : 0)).toFixed(2),
  };
}

export interface CaseTotals {
  totalAmountWithTax: string;
  revenue: string | null;
  cost: string | null;
  profit: string | null;
  outstandingAmount: string | null;
}

const money = (v: number | null) => (v === null ? null : v.toFixed(2));

/**
 * Tổng header của phiếu nhập tay từ các dòng còn hiệu lực, cùng quy tắc ghi nhận với phiếu đồng bộ:
 * doanh thu, chi phí, lãi và còn thu chỉ có khi hoàn thành. `paid` là số đã thu.
 */
export function computeCaseTotals(
  lines: ReadonlyArray<LineFields>,
  status: CaseStatus,
  paid: number | string | null = 0,
): CaseTotals {
  const live = lines.filter(
    (l) => !l.externalDeletedAt && !isLineDeleted(l.overrides ?? {}),
  );
  const total = r2(live.reduce((s, l) => s + n(l.amountWithTax), 0));
  const revenue = r2(live.reduce((s, l) => s + n(l.amountBeforeTax), 0));
  const cost = r2(live.reduce((s, l) => s + n(l.partsCost), 0));
  const result = recognizeResult(status, revenue, cost);
  return {
    totalAmountWithTax: total.toFixed(2),
    revenue: money(result.revenue),
    cost: money(result.cost),
    profit: money(result.profit),
    outstandingAmount: money(
      resolveCollection(status, total, n(paid)).outstanding,
    ),
  };
}

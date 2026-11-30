import type { CaseServiceResponse } from '../dto/case-response.types';
import { CaseOrigin } from '../entities/case-garage.enums';
import { splitLedgerCommission } from './case-commission.rules';
import { resolveCostBreakdown, summarizeJournal } from './case-money.rules';

/** Quy tắc tiền riêng của file xuất (`money-rules.md` mục 2.11). */

const round2 = (n: number) => Math.round(n * 100) / 100;

export interface ExportCostSplit {
  parts: number | null;
  outsource: number | null;
  brokerCommission: number | null;
  assessorCommission: number | null;
  /** Phần TK 1543 không tách được theo số trên phiếu (sổ lệch, hoặc phiếu không có số). */
  commission: number | null;
  other: number | null;
  /** HH chung trong chi phí, không có bút toán. */
  generalCommission: number | null;
  unreconciled: number | null;
}

/**
 * Các phần cộng lại bằng chi phí. Chi phí không có bút toán thì nằm cả ở chênh lệch sổ.
 * `perCase` là HH giám định viên, môi giới trên phiếu, dùng để tách TK 1543.
 */
export function splitCost(
  cost: number | null,
  journalItems: unknown,
  generalCommission = 0,
  perCase: { assessor: number; broker: number } | null = null,
): ExportCostSplit {
  if (cost === null) {
    return {
      parts: null,
      outsource: null,
      brokerCommission: null,
      assessorCommission: null,
      commission: null,
      other: null,
      generalCommission: null,
      unreconciled: null,
    };
  }
  const breakdown = resolveCostBreakdown(
    cost,
    journalItems,
    generalCommission,
  ) ?? {
    parts: 0,
    outsource: 0,
    commission: 0,
    other: 0,
    generalCommission: round2(generalCommission),
    unreconciled: round2(cost - generalCommission),
  };
  const split = splitLedgerCommission(perCase, breakdown.commission);
  const broker = split?.broker ?? 0;
  const assessor = split?.assessor ?? 0;
  return {
    ...breakdown,
    brokerCommission: broker,
    assessorCommission: assessor,
    commission: round2(breakdown.commission - broker - assessor),
  };
}

export interface ExportRevenueSplit {
  service: number | null;
  parts: number | null;
  discount: number | null;
  /** Doanh thu − (dịch vụ + phụ tùng − chiết khấu). */
  difference: number | null;
}

/** `lines` là các dòng còn hiệu lực. Phiếu chưa ghi nhận doanh thu thì để trống cả bộ. */
export function splitRevenue(
  revenue: number | null,
  lines: ReadonlyArray<
    Pick<CaseServiceResponse, 'productTypeCode' | 'amountBeforeTax'>
  >,
  journalItems: unknown,
): ExportRevenueSplit {
  if (revenue === null) {
    return { service: null, parts: null, discount: null, difference: null };
  }
  let service = 0;
  let parts = 0;
  for (const line of lines) {
    if (line.productTypeCode === 'PT') parts += line.amountBeforeTax ?? 0;
    else service += line.amountBeforeTax ?? 0;
  }
  const discount = summarizeJournal(journalItems)?.discount ?? 0;
  return {
    service: round2(service),
    parts: round2(parts),
    discount: round2(discount),
    difference: round2(revenue - (service + parts - discount)),
  };
}

/**
 * Giá vốn một dòng, đọc số đang lưu (mục 2.6). Phiếu đồng bộ: `partsCost` là đơn giá vốn,
 * `totalCost` là tổng vốn. Phiếu nhập tay: `partsCost` là tổng vốn của dòng (`computeCaseTotals`).
 */
export function lineCost(
  line: Pick<CaseServiceResponse, 'partsCost' | 'totalCost' | 'quantity'>,
  origin: CaseOrigin,
): { unit: number; total: number } {
  const stored = line.partsCost ?? 0;
  const quantity = line.quantity || 1;
  if (origin === CaseOrigin.NATIVE) {
    return { unit: round2(stored / quantity), total: stored };
  }
  const total = line.totalCost ?? 0;
  return { unit: stored, total: total > 0 ? total : round2(stored * quantity) };
}

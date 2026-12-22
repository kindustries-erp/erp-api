import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { toVnWall } from '@/v2/core/platform/base/helpers/vn-time.util';
import { GARAGE_DEBT_BASELINE_DATE } from '../../cashflow-garage/helpers/garage-debt-sql.helper';
import {
  PERIOD_DEBT_GROUP_KEYS,
  type PeriodDebtGroupKey,
  type PeriodDebtGroupSection,
  type PeriodPayableCaseRow,
  type PeriodUnifiedDebtCaseRow,
} from '../dto/period-report.types';

/** Ngày theo giờ VN (YYYY-MM-DD). */
export const vnToday = (now = new Date()): string =>
  toVnWall(now).toISOString().slice(0, 10);

/** Kẹp ngày đầu kỳ theo mốc theo dõi công nợ, như danh sách công nợ V2. */
export const clampFrom = (from?: string) =>
  from && from > GARAGE_DEBT_BASELINE_DATE ? from : GARAGE_DEBT_BASELINE_DATE;

const pad = (n: number) => String(n).padStart(2, '0');

/** Cột `date` của Postgres: driver trả Date lúc 0 giờ theo giờ máy chủ, nên đọc theo giờ máy chủ. */
export const dateText = (v: unknown): string | null => {
  if (v instanceof Date) {
    return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  }
  return typeof v === 'string' && v ? v.slice(0, 10) : null;
};

export const text = (v: unknown): string => (typeof v === 'string' ? v : '');

/** Điều kiện chung của khoản nợ còn hiệu lực trong sổ nợ (bí danh `d`). */
export function activeLedger(
  qb: SelectQueryBuilder<ObjectLiteral>,
  direction: 'RECEIVABLE' | 'PAYABLE',
): SelectQueryBuilder<ObjectLiteral> {
  return qb
    .where('d.is_deleted = false')
    .andWhere("d.status <> 'VOID'")
    .andWhere('d.excluded = false')
    .andWhere('d.direction = :dir', { dir: direction });
}

const GROUP_LABEL: Record<PeriodDebtGroupKey, string> = {
  enterprise: 'Doanh nghiệp',
  individual: 'Cá nhân',
  insurance: 'Bảo hiểm',
};

const mergeLabels = (existing: string, next: string) => {
  const parts = new Set(
    existing
      .split(' / ')
      .map((s) => s.trim())
      .filter((s) => s && s !== '—'),
  );
  if (next && next !== '—') parts.add(next.trim());
  return parts.size > 0 ? [...parts].join(' / ') : '—';
};

/** Gộp phải thu và phải trả theo từng phiếu dịch vụ (hiển thị toàn bộ, không lọc bỏ phiếu đã tất toán). */
export function mergeUnifiedDebtCaseRows(
  customerSections: PeriodDebtGroupSection[],
  payableCaseRows: PeriodPayableCaseRow[],
): PeriodUnifiedDebtCaseRow[] {
  const byKey = new Map<string, PeriodUnifiedDebtCaseRow>();

  for (const key of PERIOD_DEBT_GROUP_KEYS) {
    const sec = customerSections.find((s) => s.key === key);
    if (!sec) continue;
    const groupLabel = GROUP_LABEL[key];
    for (const c of sec.cases) {
      const mapKey = c.caseId || `REC:${c.soChungTu}:${c.bienSoXe}`;
      const existing = byKey.get(mapKey);
      if (!existing) {
        byKey.set(mapKey, {
          caseId: c.caseId,
          customerGroup: groupLabel,
          licensePlate: c.bienSoXe,
          caseCode: c.soChungTu,
          customerName: c.partnerTitle || '—',
          supplierName: '—',
          receivableTotal: c.totalAmount,
          receivablePaid: c.paidAmount,
          receivableBalance: c.balanceAmount,
          recAging0_30: c.aging0_30,
          recAging31_60: c.aging31_60,
          recAging61_90: c.aging61_90,
          recAgingOver90: c.agingOver90,
          recMaxAgingDays: c.maxAgingDays,
          payableTotal: 0,
          payablePaid: 0,
          payableBalance: 0,
          payAging0_30: 0,
          payAging31_60: 0,
          payAging61_90: 0,
          payAgingOver90: 0,
          payMaxAgingDays: 0,
          dueDate: c.completedDate,
        });
      } else {
        existing.customerGroup = mergeLabels(
          existing.customerGroup,
          groupLabel,
        );
        existing.customerName = mergeLabels(
          existing.customerName,
          c.partnerTitle,
        );
        existing.receivableTotal += c.totalAmount;
        existing.receivablePaid += c.paidAmount;
        existing.receivableBalance += c.balanceAmount;
        existing.recAging0_30 += c.aging0_30;
        existing.recAging31_60 += c.aging31_60;
        existing.recAging61_90 += c.aging61_90;
        existing.recAgingOver90 += c.agingOver90;
        existing.recMaxAgingDays = Math.max(
          existing.recMaxAgingDays,
          c.maxAgingDays,
        );
      }
    }
  }

  payableCaseRows.forEach((p, idx) => {
    const mapKey = p.caseId || `PAY:${idx}:${p.supplierName}`;
    const existing = byKey.get(mapKey);
    if (!existing) {
      byKey.set(mapKey, {
        caseId: p.caseId,
        customerGroup: '—',
        licensePlate: p.licensePlate,
        caseCode: p.caseCode || '—',
        customerName: '—',
        supplierName: p.supplierName || '—',
        receivableTotal: 0,
        receivablePaid: 0,
        receivableBalance: 0,
        recAging0_30: 0,
        recAging31_60: 0,
        recAging61_90: 0,
        recAgingOver90: 0,
        recMaxAgingDays: 0,
        payableTotal: p.totalAmount,
        payablePaid: p.paidAmount,
        payableBalance: p.balanceAmount,
        payAging0_30: p.aging0_30,
        payAging31_60: p.aging31_60,
        payAging61_90: p.aging61_90,
        payAgingOver90: p.agingOver90,
        payMaxAgingDays: p.maxAgingDays,
        dueDate: p.dueDate,
      });
    } else {
      existing.supplierName = mergeLabels(
        existing.supplierName,
        p.supplierName,
      );
      existing.payableTotal += p.totalAmount;
      existing.payablePaid += p.paidAmount;
      existing.payableBalance += p.balanceAmount;
      existing.payAging0_30 += p.aging0_30;
      existing.payAging31_60 += p.aging31_60;
      existing.payAging61_90 += p.aging61_90;
      existing.payAgingOver90 += p.agingOver90;
      existing.payMaxAgingDays = Math.max(
        existing.payMaxAgingDays,
        p.maxAgingDays,
      );
      if (!existing.dueDate && p.dueDate) existing.dueDate = p.dueDate;
    }
  });

  return [...byKey.values()].sort(
    (a, b) =>
      Math.max(b.recMaxAgingDays, b.payMaxAgingDays) -
        Math.max(a.recMaxAgingDays, a.payMaxAgingDays) ||
      b.receivableBalance +
        b.payableBalance -
        (a.receivableBalance + a.payableBalance) ||
      b.caseCode.localeCompare(a.caseCode),
  );
}

import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { CaseStatus } from '../entities/case-garage.enums';
import { LEGACY_HAS_LINKED_INVOICE_SQL as LINKED } from '../legacy-source/legacy-case.sql';
import { einvoiceExportedSql } from './case-einvoice-filter.helper';
import { CaseDataWarning } from '../rules/case-warnings.rules';
import {
  COMPUTED_WARNING_SQL,
  COST_SQL,
  OUTSTANDING_SQL,
  OVER_COLLECTED_SQL,
  PAID_OUT_SQL,
  PAID_SQL,
  PAYABLE_SQL,
  WARNING_COUNT_SQL,
} from './case-query.money';

type Qb = SelectQueryBuilder<ObjectLiteral>;
type Filters = Record<string, string[]> | undefined;

const TAB_STATUSES: Record<string, CaseStatus[]> = {
  quotation: [CaseStatus.QUOTED],
  in_progress: [CaseStatus.INTAKE, CaseStatus.IN_PROGRESS],
  completed: [CaseStatus.COMPLETED],
};

const STORED_WARNINGS: readonly string[] = Object.values(CaseDataWarning);

/** Lọc theo mã cảnh báo, hoặc `ANY` (có cảnh báo) / `NONE` (không có). Mã lạ bị bỏ qua. */
function applyWarningFilter(qb: Qb, values: string[]): void {
  const cond: string[] = [];
  const params: Record<string, string> = {};
  values.forEach((value, i) => {
    if (value === 'ANY') cond.push(`(${WARNING_COUNT_SQL}) > 0`);
    else if (value === 'NONE') cond.push(`(${WARNING_COUNT_SQL}) = 0`);
    else if (STORED_WARNINGS.includes(value)) {
      cond.push(`jsonb_exists("c"."data_warnings", :warning${i})`);
      params[`warning${i}`] = value;
    } else if (Object.hasOwn(COMPUTED_WARNING_SQL, value)) {
      cond.push(COMPUTED_WARNING_SQL[value]);
    }
  });
  if (cond.length) qb.andWhere(`(${cond.join(' OR ')})`, params);
}

const RECEIVABLE_TOTAL_SQL = 'COALESCE("c"."total_amount_with_tax", 0)';

/**
 * Tình trạng thu/chi so số đã thu (đã trả) với tổng, mọi trạng thái phiếu: `UNPAID` chưa thu và tổng > 0,
 * `PARTIAL` đã thu mà còn thiếu, `PAID` đã thu bằng tổng (> 0), `OVER` có phần dư. Giá trị lạ bị bỏ qua.
 * Có `over` (phần dư tính riêng từng bên) thì một phiếu có thể vừa `PARTIAL` vừa `OVER`: khách dư, bảo hiểm còn nợ.
 */
export function paymentStatusSql(
  paid: string,
  total: string,
  values: string[],
  over?: string,
): string | null {
  const conds: Record<string, string> = {
    UNPAID: `(${paid} <= 0 AND ${total} > 0)`,
    PARTIAL: over
      ? `(${paid} > 0 AND ${total} - ${paid} + ${over} > 0)`
      : `(${paid} > 0 AND ${paid} < ${total})`,
    PAID: `(${total} > 0 AND ${paid} = ${total}${over ? ` AND ${over} <= 0` : ''})`,
    OVER: over ? `(${over} > 0)` : `(${paid} > ${total})`,
  };
  const cond = [...new Set(values)]
    .filter((v) => Object.hasOwn(conds, v))
    .map((v) => conds[v]);
  return cond.length ? `(${cond.join(' OR ')})` : null;
}

/** Bộ lọc đặc thù của danh sách vụ việc không phải cột đơn (tab trạng thái, tiến độ thu, loại trừ, HĐ liên kết, HĐ Viettel, cảnh báo). */
export function applyCaseSpecialFilters(qb: Qb, filters: Filters): void {
  if (!filters) return;
  const tab = filters.statusTab;
  if (tab?.length) {
    const statuses = tab.flatMap((k) => TAB_STATUSES[k] ?? []);
    if (statuses.length)
      qb.andWhere('"c"."status" IN (:...tabStatuses)', {
        tabStatuses: statuses,
      });
  }
  const progress = filters.collectionProgress;
  if (progress?.length) {
    const paid = PAID_SQL;
    const out = OUTSTANDING_SQL;
    const cond: string[] = [];
    if (progress.includes('PAID')) cond.push(`(${out} <= 0 AND ${paid} > 0)`);
    if (progress.includes('PARTIAL')) cond.push(`(${paid} > 0 AND ${out} > 0)`);
    if (progress.includes('UNPAID')) cond.push(`(${paid} <= 0 AND ${out} > 0)`);
    if (cond.length) qb.andWhere(`(${cond.join(' OR ')})`);
  }
  const receivable = filters.receivableStatus?.length
    ? paymentStatusSql(
        PAID_SQL,
        RECEIVABLE_TOTAL_SQL,
        filters.receivableStatus,
        OVER_COLLECTED_SQL,
      )
    : null;
  if (receivable) qb.andWhere(receivable);
  // Chi: chỉ phiếu đã ghi nhận chi phí (cùng điều kiện với Còn phải trả).
  const payable = filters.payableStatus?.length
    ? paymentStatusSql(PAID_OUT_SQL, PAYABLE_SQL, filters.payableStatus)
    : null;
  if (payable) qb.andWhere(`(${COST_SQL} IS NOT NULL AND ${payable})`);
  const rules = filters.exclusionRules;
  if (rules?.length) {
    const cond: string[] = [];
    if (rules.includes('EXCLUDE_REPORTS'))
      cond.push('"c"."exclude_from_reports" IS TRUE');
    if (rules.includes('EXCLUDE_DEBT'))
      cond.push('"c"."exclude_from_debt" IS TRUE');
    if (rules.includes('NORMAL'))
      cond.push(
        '("c"."exclude_from_reports" IS NOT TRUE AND "c"."exclude_from_debt" IS NOT TRUE)',
      );
    if (cond.length) qb.andWhere(`(${cond.join(' OR ')})`);
  }
  const linked = filters.hasLinkedInvoice;
  if (linked?.length) {
    const cond: string[] = [];
    if (linked.includes('YES')) cond.push(LINKED);
    if (linked.includes('NO')) cond.push(`NOT ${LINKED}`);
    if (cond.length) qb.andWhere(`(${cond.join(' OR ')})`);
  }
  const einvoices = filters.einvoices?.length
    ? einvoiceExportedSql(filters.einvoices)
    : null;
  if (einvoices) qb.andWhere(einvoices);
  if (filters.dataWarnings?.length) {
    applyWarningFilter(qb, filters.dataWarnings);
  }
}

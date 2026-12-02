import type { ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { CaseStatus } from '../entities/case-garage.enums';
import { LEGACY_HAS_LINKED_INVOICE_SQL as LINKED } from '../legacy-source/legacy-case.sql';
import { CaseDataWarning } from '../rules/case-warnings.rules';
import type { CaseReadWarning } from '../rules/case-settlement.rules';
import {
  OUTSTANDING_SQL,
  PAID_SQL,
  READ_WARNING_SQL,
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
    } else if (Object.hasOwn(READ_WARNING_SQL, value)) {
      cond.push(READ_WARNING_SQL[value as CaseReadWarning]);
    }
  });
  if (cond.length) qb.andWhere(`(${cond.join(' OR ')})`, params);
}

/** Bộ lọc đặc thù của danh sách vụ việc không phải cột đơn (tab trạng thái, tiến độ thu, loại trừ, HĐ liên kết, cảnh báo). */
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
  if (filters.dataWarnings?.length) {
    applyWarningFilter(qb, filters.dataWarnings);
  }
}

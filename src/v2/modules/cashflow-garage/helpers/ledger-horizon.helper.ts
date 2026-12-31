import type { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { caseStatusNameSql } from '@/v2/modules/cases-garage/helpers/case-status-label.helper';
import {
  groupKeySql,
  groupLabelSql,
  PLATE_SQL,
  type DebtGroupBy,
} from './debt-group.sql';
import { horizonDateSqlCondition } from './garage-debts-horizon.helper';
import { ledgerWhere, type LedgerReadScope } from './ledger-read.helper';

/** Khoản phải thu còn hiệu lực thuộc một mốc thời gian (theo ngày tính nợ), nối phiếu. */
function horizonSource(
  sub: SelectQueryBuilder<ObjectLiteral>,
  scope: LedgerReadScope,
  horizon: string,
): SelectQueryBuilder<ObjectLiteral> {
  ledgerWhere(sub, 'RECEIVABLE', scope);
  return sub
    .leftJoin('cases_garage', 'cg', 'cg.id = d.case_id')
    .andWhere(horizonDateSqlCondition(horizon, 'd.due_base_date'));
}

/**
 * Phiếu phải thu của một mốc, mỗi dòng một phiếu (gộp phần khách và bảo hiểm). Bí danh ngoài `g`, tên cột
 * camelCase khớp `TimeHorizonCaseItem`.
 */
export function buildHorizonCasesQuery(
  ds: DataSource,
  scope: LedgerReadScope,
  horizon: string,
): SelectQueryBuilder<ObjectLiteral> {
  return ds.createQueryBuilder().from((sub) => {
    const caseKey = 'COALESCE(d.case_id::text, d.id::text)';
    sub
      .select(caseKey, 'id')
      .addSelect('MAX(d.case_id::text)', 'caseId')
      .addSelect('MAX(cg.case_code)', 'soChungTu')
      .addSelect(`MAX(${PLATE_SQL})`, 'bienSoXe')
      .addSelect(`COALESCE(MAX(cg.account_key), '')`, 'accountKey')
      .addSelect(`MAX(NULLIF(TRIM(cg.customer_code), ''))`, 'customerCode')
      .addSelect('MAX(cg.customer_name)', 'customerName')
      .addSelect('COALESCE(SUM(d.original_amount), 0)::numeric', 'totalAmount')
      .addSelect('COALESCE(SUM(d.settled_amount), 0)::numeric', 'paidAmount')
      .addSelect('COALESCE(SUM(d.balance_amount), 0)::numeric', 'balanceAmount')
      .addSelect(
        `TO_CHAR(MIN(d.due_base_date), 'YYYY-MM-DD"T"HH24:MI:SS')`,
        'completionDate',
      )
      .addSelect(
        'COALESCE(CURRENT_DATE - MIN(d.due_base_date), 0)::int',
        'agingDays',
      )
      .addSelect('MAX(d.branch_external_id)', 'branchExternalId')
      .addSelect(
        `COALESCE(MAX(${caseStatusNameSql('cg')}), 'Hoàn tất')`,
        'status',
      )
      .addSelect(`COALESCE(MAX(cg.internal_notes), '')`, 'description');
    return horizonSource(sub, scope, horizon).groupBy(caseKey);
  }, 'g');
}

/** Top nhóm còn nợ của một mốc theo `groupBy`. */
export function buildHorizonTopQuery(
  ds: DataSource,
  scope: LedgerReadScope,
  horizon: string,
  groupBy: DebtGroupBy,
  limit = 5,
): SelectQueryBuilder<ObjectLiteral> {
  const key = groupKeySql(groupBy);
  const sub = ds
    .createQueryBuilder()
    .select(key, 'group_key')
    .addSelect(groupLabelSql(groupBy), 'group_label')
    .addSelect(`COALESCE(MAX(cg.account_key), '')`, 'account_key')
    .addSelect(
      `ARRAY_REMOVE(ARRAY_AGG(DISTINCT ${PLATE_SQL}), NULL)`,
      'license_plates',
    )
    .addSelect(
      `COALESCE(STRING_AGG(DISTINCT NULLIF(TRIM(cg.customer_name), ''), ', '), '')`,
      'customer_names',
    )
    .addSelect('COALESCE(SUM(d.balance_amount), 0)::numeric', 'balance')
    .addSelect('COUNT(DISTINCT d.case_id)::int', 'cnt');
  return horizonSource(sub, scope, horizon)
    .groupBy(key)
    .having('SUM(d.balance_amount) > 0')
    .orderBy('balance', 'DESC')
    .addOrderBy('group_key', 'ASC')
    .limit(limit);
}

import type { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { caseStatusNameSql } from '@/v2/modules/cases-garage/helpers/case-status-label.helper';
import {
  agingSumColumns,
  LEDGER_COUNTED_PAID_SQL,
} from './garage-debt-sql.helper';
import {
  assertDirectionGroupBy,
  CUSTOMER_FILTER_SQL,
  distinctText,
  groupKeySql,
  groupLabelSql,
  MAX_AGING_SQL,
  PARTY_DISPLAY_SQL,
  partyAmountColumns,
  PLATE_SQL,
  VEHICLE_BRAND_SQL,
  VEHICLE_FILTER_SQL,
  VEHICLE_INFO_FILTER_SQL,
  VEHICLE_MODEL_SQL,
  type DebtDirection,
  type DebtGroupBy,
} from './debt-group.sql';
import { invoiceCoverageColumns } from './debt-invoice-coverage.sql';
import { ledgerWhere, type LedgerReadScope } from './ledger-read.helper';

export interface DebtGroupFilter {
  direction: DebtDirection;
  groupBy: DebtGroupBy;
  /** Có thì chỉ lấy đúng một nhóm (chi tiết). */
  groupKey?: string;
  /** Người gọi được xem hóa đơn (`INVOICES:READ`); không thì các cột hóa đơn là NULL. */
  withInvoices?: boolean;
}

/** Nguồn chung: khoản nợ còn hiệu lực theo chiều, nối phiếu, (tùy chọn) đúng một nhóm. */
function ledgerSource(
  sub: SelectQueryBuilder<ObjectLiteral>,
  scope: LedgerReadScope,
  f: DebtGroupFilter,
): SelectQueryBuilder<ObjectLiteral> {
  assertDirectionGroupBy(f.direction, f.groupBy);
  ledgerWhere(sub, f.direction, scope);
  sub.leftJoin('cases_garage', 'cg', 'cg.id = d.case_id');
  if (f.groupKey !== undefined) {
    sub.andWhere(`${groupKeySql(f.groupBy)} = :debtGroupKey`, {
      debtGroupKey: f.groupKey,
    });
  }
  return sub;
}

const PARTY_COLUMNS = partyAmountColumns(LEDGER_COUNTED_PAID_SQL);

/** Cột tiền, đối tượng và tuổi nợ dùng chung cho mọi mức gộp. */
function amountColumns(sub: SelectQueryBuilder<ObjectLiteral>): void {
  sub
    .addSelect('COUNT(DISTINCT d.case_id)::int', 'case_count')
    .addSelect('COALESCE(SUM(d.original_amount), 0)::numeric', 'total_amount')
    .addSelect(
      `COALESCE(SUM(${LEDGER_COUNTED_PAID_SQL}), 0)::numeric`,
      'paid_amount',
    )
    .addSelect('COALESCE(SUM(d.balance_amount), 0)::numeric', 'balance_amount');
  for (const [sql, alias] of PARTY_COLUMNS) sub.addSelect(sql, alias);
  sub
    .addSelect('MAX(d.due_base_date)', 'latest_date')
    .addSelect('MIN(d.due_base_date)', 'oldest_date')
    .addSelect(MAX_AGING_SQL, 'max_aging_days')
    .addSelect(agingSumColumns('d.balance_amount', 'd.due_base_date'));
}

/** Cột mô tả để lần ngược sang cách gộp khác (biển số, khách, đối tượng). */
function contextColumns(sub: SelectQueryBuilder<ObjectLiteral>): void {
  sub
    .addSelect(
      `ARRAY_REMOVE(ARRAY_AGG(DISTINCT ${PLATE_SQL}), NULL)`,
      'license_plates',
    )
    .addSelect(distinctText(PLATE_SQL), 'license_plates_text')
    .addSelect(distinctText('cg.chassis_number'), 'chassis_numbers')
    .addSelect(distinctText(VEHICLE_BRAND_SQL), 'vehicle_brand_names')
    .addSelect(distinctText(VEHICLE_MODEL_SQL), 'vehicle_model_names')
    .addSelect(distinctText(VEHICLE_FILTER_SQL), 'vehicle_filter')
    .addSelect(distinctText(VEHICLE_INFO_FILTER_SQL), 'vehicle_info_filter')
    .addSelect(distinctText('cg.customer_name'), 'customer_names')
    .addSelect(distinctText('cg.customer_code'), 'customer_codes')
    .addSelect(distinctText(CUSTOMER_FILTER_SQL), 'customer_filter')
    .addSelect(distinctText(PARTY_DISPLAY_SQL), 'party_names')
    .addSelect(`COALESCE(MAX(cg.account_key), '')`, 'account_key')
    .addSelect('MAX(d.branch_external_id)', 'branch_external_id');
}

/** Danh sách công nợ gộp theo `groupBy`. Bí danh ngoài `g`, khóa nhóm `g.group_key`. */
export function buildDebtGroupQuery(
  ds: DataSource,
  scope: LedgerReadScope,
  f: DebtGroupFilter,
): SelectQueryBuilder<ObjectLiteral> {
  return ds.createQueryBuilder().from((sub) => {
    const key = groupKeySql(f.groupBy);
    sub
      .select(key, 'group_key')
      .addSelect(`'${f.groupBy}'`, 'group_by')
      .addSelect(groupLabelSql(f.groupBy), 'group_label');
    contextColumns(sub);
    amountColumns(sub);
    invoiceCoverageColumns(sub, f.withInvoices);
    return ledgerSource(sub, scope, f).groupBy(key);
  }, 'g');
}

/** Phiếu trong một nhóm (mỗi dòng một phiếu, gộp mọi đối tượng của phiếu). Bí danh ngoài `g`. */
export function buildDebtGroupCasesQuery(
  ds: DataSource,
  scope: LedgerReadScope,
  f: DebtGroupFilter & { groupKey: string },
): SelectQueryBuilder<ObjectLiteral> {
  return ds.createQueryBuilder().from((sub) => {
    const caseKey = 'COALESCE(d.case_id::text, d.id::text)';
    sub
      .select(caseKey, 'row_key')
      .addSelect('MAX(d.case_id::text)', 'case_id')
      .addSelect(`COALESCE(MAX(cg.case_code), '')`, 'case_code')
      .addSelect(`COALESCE(MAX(${caseStatusNameSql('cg')}), '')`, 'status_name')
      .addSelect(`COALESCE(MAX(${PLATE_SQL}), '')`, 'license_plate')
      .addSelect(`COALESCE(MAX(cg.customer_name), '')`, 'customer_name')
      .addSelect(distinctText(PARTY_DISPLAY_SQL), 'party_names');
    amountColumns(sub);
    invoiceCoverageColumns(sub, f.withInvoices);
    return ledgerSource(sub, scope, f).groupBy(caseKey);
  }, 'g');
}

/**
 * Bảng phụ của một nhóm: gộp theo xe thì tách theo đối tượng (khách, bảo hiểm, NCC, hoa hồng);
 * gộp theo khách, đối tượng hoặc tháng thì tách theo xe.
 */
export function buildDebtGroupBreakdownQuery(
  ds: DataSource,
  scope: LedgerReadScope,
  f: DebtGroupFilter & { groupKey: string },
): SelectQueryBuilder<ObjectLiteral> {
  const by: DebtGroupBy = f.groupBy === 'vehicle' ? 'party' : 'vehicle';
  const key = groupKeySql(by);
  const sub = ds
    .createQueryBuilder()
    .select(key, 'group_key')
    .addSelect(`'${by}'`, 'group_by')
    .addSelect(groupLabelSql(by), 'group_label')
    .addSelect('MAX(d.party_type)', 'party_type');
  amountColumns(sub);
  invoiceCoverageColumns(sub, f.withInvoices);
  return ledgerSource(sub, scope, f)
    .groupBy(key)
    .orderBy('balance_amount', 'DESC')
    .addOrderBy('group_label', 'ASC');
}

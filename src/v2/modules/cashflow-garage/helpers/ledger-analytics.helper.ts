import type { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import type { GarageTopDebtPartner } from '../dto/garage-debts-analytics.types';
import { buildDebtGroupQuery } from './debt-group-ledger.helper';
import { toDebtGroupRow } from './debt-group-row.mapper';
import type { DebtDirection, DebtGroupBy } from './debt-group.sql';
import {
  agingSumColumns,
  dueWithinDaysColumn,
  LEDGER_COUNTED_PAID_SQL,
} from './garage-debt-sql.helper';
import { excessTotalColumns } from './ledger-excess.helper';
import { ledgerWhere, type LedgerReadScope } from './ledger-read.helper';

type Row = Record<string, unknown>;

/** Tổng phát sinh, đã thu/chi, còn nợ, phần thu/chi vượt, tuổi nợ và phần đến hạn trong 7 ngày của một chiều. */
export function ledgerTotalsQuery(
  ds: DataSource,
  direction: DebtDirection,
  scope: LedgerReadScope,
): SelectQueryBuilder<ObjectLiteral> {
  const qb = ds
    .createQueryBuilder()
    .select('COALESCE(SUM(d.original_amount), 0)::numeric', 'total')
    .addSelect(`COALESCE(SUM(${LEDGER_COUNTED_PAID_SQL}), 0)::numeric`, 'paid')
    .addSelect('COALESCE(SUM(d.balance_amount), 0)::numeric', 'remaining')
    .addSelect(agingSumColumns('d.balance_amount', 'd.due_base_date'))
    .addSelect(
      dueWithinDaysColumn('d.balance_amount', 'd.due_base_date', 7, 'due_week'),
    );
  for (const [sql, alias] of excessTotalColumns()) qb.addSelect(sql, alias);
  ledgerWhere(qb, direction, scope);
  return qb;
}

/** Tiền đã thu (phải thu) hoặc đã chi (phải trả) theo tháng của ngày tính nợ. */
export function ledgerMonthlyPaidQuery(
  ds: DataSource,
  direction: DebtDirection,
  scope: LedgerReadScope,
): SelectQueryBuilder<ObjectLiteral> {
  const month = `TO_CHAR(d.due_base_date, 'YYYY-MM')`;
  const qb = ds
    .createQueryBuilder()
    .select(month, 'month')
    .addSelect(`COALESCE(SUM(${LEDGER_COUNTED_PAID_SQL}), 0)::numeric`, 'paid');
  ledgerWhere(qb, direction, scope);
  return qb.groupBy(month).orderBy('month', 'ASC');
}

/** Ghép tiền thu và chi theo tháng thành dòng `{ month, cash_in, cash_out }`. */
export function mergeMonthlyCash(cashIn: Row[], cashOut: Row[]): Row[] {
  const byMonth = new Map<string, Row>();
  const put = (rows: Row[], key: 'cash_in' | 'cash_out') => {
    for (const r of rows) {
      const month = String(r.month);
      const row = byMonth.get(month) ?? { month, cash_in: 0, cash_out: 0 };
      row[key] = r.paid;
      byMonth.set(month, row);
    }
  };
  put(cashIn, 'cash_in');
  put(cashOut, 'cash_out');
  return [...byMonth.values()].sort((a, b) =>
    String(a.month).localeCompare(String(b.month)),
  );
}

/** Top nhóm còn nợ nhiều nhất theo `groupBy` (dùng chung khóa với danh sách để mở chi tiết). */
export async function ledgerTopGroups(
  ds: DataSource,
  direction: DebtDirection,
  groupBy: DebtGroupBy,
  scope: LedgerReadScope,
  limit = 5,
): Promise<GarageTopDebtPartner[]> {
  const raw = await buildDebtGroupQuery(ds, scope, { direction, groupBy })
    .select('g.*')
    .where('g.balance_amount > 0')
    .orderBy('g.balance_amount', 'DESC')
    .addOrderBy('g.group_key', 'ASC')
    .limit(limit)
    .getRawMany<Row>();
  return raw.map((r) => {
    const g = toDebtGroupRow(r);
    return {
      groupBy,
      groupKey: g.groupKey,
      accountKey: g.accountKey,
      partnerCode: partnerCode(groupBy, g.groupKey),
      partnerName:
        groupBy === 'vehicle' ? g.customerNames || g.groupLabel : g.groupLabel,
      licensePlates: g.licensePlates,
      totalAmount: g.totalAmount,
      balanceAmount: g.balanceAmount,
      overdueAmount: g.aging31_60 + g.aging61_90 + g.agingOver90,
      maxAgingDays: g.maxAgingDays,
      caseCount: g.caseCount,
    };
  });
}

/** Mã hiển thị: biển số, mã khách (bỏ tiền tố tài khoản) hoặc mã đối tượng (bỏ tiền tố loại). */
function partnerCode(groupBy: DebtGroupBy, key: string): string {
  if (groupBy === 'vehicle') return key;
  const code = key.slice(key.indexOf('|') + 1);
  return code.startsWith('case:') ? 'UNKNOWN' : code;
}

import type { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { toMoney } from '@/v2/core/flows/debts';
import type {
  GarageDebtMonth,
  GarageDebtMonthAmounts,
  GarageTopDebtPartner,
} from '../dto/garage-debts-analytics.types';
import { buildDebtGroupQuery } from './debt-group-ledger.helper';
import { toDebtGroupRow } from './debt-group-row.mapper';
import {
  partyCondSql,
  partySum,
  type DebtDirection,
  type DebtGroupBy,
} from './debt-group.sql';
import {
  agingSumColumns,
  dueWithinDaysColumn,
  LEDGER_COUNTED_PAID_SQL,
} from './garage-debt-sql.helper';
import { excessTotalColumns } from './ledger-excess.helper';
import { ledgerWhere, type LedgerReadScope } from './ledger-read.helper';
import { SUPPLIER_UNKNOWN_KEY } from './payable-split.rule';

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

const SUPPLIER_SQL = partyCondSql('supplier');
/** Dòng NCC gốc có `party_key` rỗng; mỗi nhà gia công ngoài là một dòng có khóa riêng. */
const PARTS_SQL = `${SUPPLIER_SQL} AND d.party_key = ''`;

/** Điều kiện của từng phần còn nợ theo chiều; tên cột là `left_<khóa>`. */
const REMAINING_BY: Record<DebtDirection, Record<string, string>> = {
  RECEIVABLE: {
    customer: partyCondSql('customer'),
    insurer: partyCondSql('insurer'),
  },
  PAYABLE: {
    parts: PARTS_SQL,
    outsource: `${SUPPLIER_SQL} AND d.party_key <> ''`,
    commission: partyCondSql('commission'),
    unclassified: `${PARTS_SQL} AND d.party_code = '${SUPPLIER_UNKNOWN_KEY}'`,
  },
};

/** Phát sinh, đã thu/chi, còn nợ (tổng và theo bên), số phiếu của một chiều theo tháng của ngày tính nợ. */
export function ledgerMonthlyQuery(
  ds: DataSource,
  direction: DebtDirection,
  scope: LedgerReadScope,
): SelectQueryBuilder<ObjectLiteral> {
  const month = `TO_CHAR(d.due_base_date, 'YYYY-MM')`;
  const qb = ds
    .createQueryBuilder()
    .select(month, 'month')
    .addSelect('COALESCE(SUM(d.original_amount), 0)::numeric', 'total')
    .addSelect(`COALESCE(SUM(${LEDGER_COUNTED_PAID_SQL}), 0)::numeric`, 'paid')
    .addSelect('COALESCE(SUM(d.balance_amount), 0)::numeric', 'remaining')
    .addSelect('COUNT(DISTINCT d.case_id)::int', 'case_count');
  for (const [key, cond] of Object.entries(REMAINING_BY[direction]))
    qb.addSelect(partySum(cond, 'd.balance_amount'), `left_${key}`);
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

const moneyOf = (r: Row | undefined, key: string) =>
  toMoney((r?.[key] ?? 0) as string);

const monthAmounts = (r: Row | undefined): GarageDebtMonthAmounts => ({
  total: moneyOf(r, 'total'),
  paid: moneyOf(r, 'paid'),
  remaining: moneyOf(r, 'remaining'),
  caseCount: Number(r?.case_count) || 0,
});

/** Ghép phải thu và phải trả theo tháng, cũ trước mới sau; tháng chỉ có một chiều thì chiều kia = 0. */
export function mergeMonthlyDebts(
  receivable: Row[],
  payable: Row[],
): GarageDebtMonth[] {
  const byMonth = (rows: Row[]) =>
    new Map(rows.map((r) => [String(r.month), r]));
  const rec = byMonth(receivable);
  const pay = byMonth(payable);
  return [...new Set([...rec.keys(), ...pay.keys()])]
    .sort((a, b) => a.localeCompare(b))
    .map((month) => ({
      month,
      receivable: {
        ...monthAmounts(rec.get(month)),
        remainingBy: {
          customer: moneyOf(rec.get(month), 'left_customer'),
          insurer: moneyOf(rec.get(month), 'left_insurer'),
        },
      },
      payable: {
        ...monthAmounts(pay.get(month)),
        remainingBy: {
          parts: moneyOf(pay.get(month), 'left_parts'),
          outsource: moneyOf(pay.get(month), 'left_outsource'),
          commission: moneyOf(pay.get(month), 'left_commission'),
          unclassified: moneyOf(pay.get(month), 'left_unclassified'),
        },
      },
    }));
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

import type { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import {
  distinctText,
  PARTY_DISPLAY_SQL,
  PLATE_SQL,
  type DebtDirection,
} from './debt-group.sql';
import {
  LEDGER_COUNTED_PAID_SQL,
  LEDGER_OVERPAID_SQL,
  LEDGER_SUPPLIER_EXCESS_SQL,
} from './garage-debt-sql.helper';
import { ledgerWhere, type LedgerReadScope } from './ledger-read.helper';

/** Loại thu, chi vượt trên tổng quan: thu dư, chi dư, chi vượt phần NCC (phiếu có hoa hồng). */
export const DEBT_EXCESS_KINDS = [
  'over-collected',
  'over-paid',
  'supplier-excess',
] as const;
export type DebtExcessKind = (typeof DEBT_EXCESS_KINDS)[number];

export const isDebtExcessKind = (v: string): v is DebtExcessKind =>
  (DEBT_EXCESS_KINDS as readonly string[]).includes(v);

interface ExcessSource {
  direction: DebtDirection;
  /** Số tiền vượt của một dòng nợ. */
  excess: string;
  /** Số đã thu/chi hiển thị của dòng, sao cho `đã thu/chi − phát sinh = vượt`. */
  paid: string;
}

const SOURCES: Record<DebtExcessKind, ExcessSource> = {
  'over-collected': {
    direction: 'RECEIVABLE',
    excess: LEDGER_OVERPAID_SQL,
    paid: LEDGER_COUNTED_PAID_SQL,
  },
  'over-paid': {
    direction: 'PAYABLE',
    excess: LEDGER_OVERPAID_SQL,
    paid: LEDGER_COUNTED_PAID_SQL,
  },
  // "Đã chi" của tổng quan bỏ phần vượt này; danh sách phải hiện số thực chi để thấy chỗ vượt.
  'supplier-excess': {
    direction: 'PAYABLE',
    excess: LEDGER_SUPPLIER_EXCESS_SQL,
    paid: 'd.settled_amount',
  },
};

/** Khóa một phiếu; dòng nợ không gắn phiếu đứng riêng. Dùng chung cho số đếm và danh sách. */
const CASE_KEY = 'COALESCE(d.case_id::text, d.id::text)';

/** Cột tổng tiền và số phiếu vượt của một chiều nợ, cho truy vấn tổng quan (bí danh `d`). */
export function excessTotalColumns(): ReadonlyArray<[string, string]> {
  return (
    [
      [LEDGER_OVERPAID_SQL, 'overpaid'],
      [LEDGER_SUPPLIER_EXCESS_SQL, 'supplier_excess'],
    ] as const
  ).flatMap(
    ([sql, alias]): Array<[string, string]> => [
      [`COALESCE(SUM(${sql}), 0)::numeric`, alias],
      [
        `COUNT(DISTINCT CASE WHEN ${sql} > 0 THEN ${CASE_KEY} END)::int`,
        `${alias}_count`,
      ],
    ],
  );
}

/**
 * Phiếu có thu/chi vượt, mỗi dòng một phiếu và chỉ cộng các dòng nợ đang vượt, nên tổng danh sách bằng số
 * trên tổng quan. Bí danh ngoài `g`, tên cột khớp `DebtExcessCaseItem`.
 */
export function buildExcessCasesQuery(
  ds: DataSource,
  scope: LedgerReadScope,
  kind: DebtExcessKind,
): SelectQueryBuilder<ObjectLiteral> {
  const { direction, excess, paid } = SOURCES[kind];
  return ds.createQueryBuilder().from((sub) => {
    sub
      .select(CASE_KEY, 'id')
      .addSelect('MAX(d.case_id::text)', 'caseId')
      .addSelect(`COALESCE(MAX(cg.case_code), '')`, 'caseCode')
      .addSelect(`COALESCE(MAX(${PLATE_SQL}), '')`, 'licensePlate')
      .addSelect(`COALESCE(MAX(cg.customer_name), '')`, 'customerName')
      .addSelect(distinctText(PARTY_DISPLAY_SQL), 'partyNames')
      .addSelect(`TO_CHAR(MIN(d.due_base_date), 'YYYY-MM-DD')`, 'dueBaseDate')
      .addSelect('COALESCE(SUM(d.original_amount), 0)::numeric', 'totalAmount')
      .addSelect(`COALESCE(SUM(${paid}), 0)::numeric`, 'paidAmount')
      .addSelect(`COALESCE(SUM(${excess}), 0)::numeric`, 'excessAmount');
    ledgerWhere(sub, direction, scope);
    return sub
      .leftJoin('cases_garage', 'cg', 'cg.id = d.case_id')
      .andWhere(`${excess} > 0`)
      .groupBy(CASE_KEY);
  }, 'g');
}

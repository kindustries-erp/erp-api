import type { DataSource, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { toMoney } from '@/v2/core/flows/debts';
import {
  assertDirectionGroupBy,
  groupKeySql,
  PARTY_DISPLAY_SQL,
  PLATE_SQL,
  partyCondSql,
  type DebtDirection,
  type DebtGroupBy,
  type DebtParty,
} from './debt-group.sql';
import { ledgerWhere, type LedgerReadScope } from './ledger-read.helper';

/** Số dòng tối đa trả về cho popup phiếu thu/chi của một ô. */
export const GROUP_ALLOCATIONS_LIMIT = 200;

export interface DebtGroupAllocationFilter {
  direction: DebtDirection;
  groupBy: DebtGroupBy;
  groupKey: string;
  party: DebtParty;
}

/** Một lần thu/chi đã phân bổ vào khoản nợ của nhóm (chỉ phân bổ còn hiệu lực). */
export interface DebtGroupAllocationRow {
  allocationId: string;
  voucherId: string | null;
  voucherCode: string;
  /** Nguồn phân bổ (`VOUCHER`, `BANK_TRANSACTION`, `NETOFF`...), để ghi nhãn khi không có phiếu. */
  sourceType: string;
  transDate: string | null;
  amount: number;
  paymentMethod: string | null;
  partnerName: string;
  caseId: string | null;
  caseCode: string;
  licensePlate: string;
}

/**
 * Phân bổ còn hiệu lực (chưa đảo, không phải dòng đảo) vào khoản nợ của một nhóm và một bên.
 * Cùng điều kiện sổ nợ với danh sách gộp nên tổng khớp ô "đã thu/đã trả" (trừ phần chi vượt NCC).
 */
export function buildDebtGroupAllocationsQuery(
  ds: DataSource,
  scope: LedgerReadScope,
  f: DebtGroupAllocationFilter,
): SelectQueryBuilder<ObjectLiteral> {
  assertDirectionGroupBy(f.direction, f.groupBy);
  const qb = ds.createQueryBuilder();
  ledgerWhere(qb, f.direction, scope);
  return qb
    .leftJoin('cases_garage', 'cg', 'cg.id = d.case_id')
    .innerJoin(
      'debt_allocations_garage',
      'a',
      'a.debt_id = d.id AND a.reversal_of_id IS NULL AND a.reversed_at IS NULL',
    )
    .leftJoin('cashflow_vouchers_garage', 'v', 'v.id = a.voucher_id')
    .andWhere(`${groupKeySql(f.groupBy)} = :debtGroupKey`, {
      debtGroupKey: f.groupKey,
    })
    .andWhere(partyCondSql(f.party))
    .select('a.id', 'allocation_id')
    .addSelect('a.voucher_id', 'voucher_id')
    .addSelect(`COALESCE(v.voucher_code, a.source_id, '')`, 'voucher_code')
    .addSelect('a.source_type', 'source_type')
    .addSelect('COALESCE(a.trans_date, v.trans_date)::text', 'trans_date')
    .addSelect('a.amount', 'amount')
    .addSelect('v.payment_method', 'payment_method')
    .addSelect(
      `COALESCE(NULLIF(TRIM(v.partner_name), ''), ${PARTY_DISPLAY_SQL}, '')`,
      'partner_name',
    )
    .addSelect('d.case_id::text', 'case_id')
    .addSelect(`COALESCE(cg.case_code, '')`, 'case_code')
    .addSelect(`COALESCE(${PLATE_SQL}, '')`, 'license_plate')
    .orderBy('trans_date', 'DESC', 'NULLS LAST')
    .addOrderBy('a.created_at', 'DESC')
    .addOrderBy('a.id', 'ASC')
    .limit(GROUP_ALLOCATIONS_LIMIT);
}

type Raw = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v : '');

export const toDebtGroupAllocationRow = (r: Raw): DebtGroupAllocationRow => ({
  allocationId: text(r.allocation_id),
  voucherId: (r.voucher_id as string | null) ?? null,
  voucherCode: text(r.voucher_code),
  sourceType: text(r.source_type),
  transDate: r.trans_date ? text(r.trans_date).slice(0, 10) : null,
  amount: toMoney(r.amount as string | number | null),
  paymentMethod: (r.payment_method as string | null) ?? null,
  partnerName: text(r.partner_name),
  caseId: (r.case_id as string | null) ?? null,
  caseCode: text(r.case_code),
  licensePlate: text(r.license_plate),
});

import type { EntityManager } from 'typeorm';

import {
  invoiceNetoffBlockedReason,
  type NetoffInvoiceRow,
} from '@/v2/modules/netoff-flow-finance/adapters/invoice-netoff-target.adapter';

import type {
  DebtCash,
  DebtInvoice,
  NettingRoom,
  NettingRow,
  NettingState,
} from '../rules/statement-invoice.rules';
import type { SettlementStatement } from '../rules/settlement-line.rules';
import {
  CASE_DEBT_IDS_SQL,
  LOCK_SETTLEMENT_LINES_SQL,
  SETTLEMENT_LINES_SQL,
  SETTLEMENT_CASH_SQL,
  SETTLEMENT_DEBT_SQL,
  SETTLEMENT_INVOICE_ROOM_SQL,
  SETTLEMENT_INVOICES_SQL,
  SETTLEMENT_NETTINGS_SQL,
  SETTLEMENT_STATEMENTS_SQL,
  SETTLEMENT_VOUCHER_AMOUNT_SQL,
} from './case-settlement.sql';

export interface SettlementDebt {
  id: string;
  caseId: string;
  direction: 'RECEIVABLE' | 'PAYABLE';
  partyType: string;
  partyKey: string;
  partyName: string | null;
  outstanding: number;
  active: boolean;
  licensePlate: string | null;
}

export type SettlementStatementRow = SettlementStatement & {
  id: string;
  date: string;
  sourceType: 'BANK' | 'CASH';
};

export type SettlementInvoiceRow = DebtInvoice & { allocationId: string };

export interface SettlementState extends NettingState {
  invoices: SettlementInvoiceRow[];
}

const unique = (ids: (string | null)[]) =>
  [...new Set(ids.filter((id): id is string => !!id))].sort();

export async function readSettlementDebt(
  manager: EntityManager,
  debtId: string,
): Promise<SettlementDebt | null> {
  const [row] = await manager.query<SettlementDebt[]>(SETTLEMENT_DEBT_SQL, [
    debtId,
  ]);
  return row ?? null;
}

export async function readVoucherAmount(
  manager: EntityManager,
  voucherId: string,
): Promise<number> {
  const [row] = await manager.query<{ amount: number }[]>(
    SETTLEMENT_VOUCHER_AMOUNT_SQL,
    [voucherId],
  );
  return row?.amount ?? 0;
}

export function readStatements(
  manager: EntityManager,
  ids: string[],
  voucherId: string | null = null,
): Promise<SettlementStatementRow[]> {
  return manager.query(SETTLEMENT_STATEMENTS_SQL, [ids, voucherId]);
}

/**
 * Tiền, hóa đơn và phần cấn giữa chúng của các khoản nợ, kèm mọi khoản dùng chung dòng tiền. `extra` là hóa
 * đơn lệnh sắp dùng.
 */
export async function readSettlementState(
  manager: EntityManager,
  debtIds: string[],
  extra: { invoiceIds?: string[] } = {},
): Promise<SettlementState> {
  const own: DebtCash[] = await manager.query(SETTLEMENT_CASH_SQL, [
    debtIds,
    [],
  ]);
  const lineIds = unique(own.map((c) => c.lineId));
  const cash: DebtCash[] = lineIds.length
    ? await manager.query(SETTLEMENT_CASH_SQL, [debtIds, lineIds])
    : own;
  const invoices: SettlementInvoiceRow[] = await manager.query(
    SETTLEMENT_INVOICES_SQL,
    [unique([...debtIds, ...cash.map((c) => c.debtId)])],
  );
  const rows: NettingRow[] = await manager.query(SETTLEMENT_NETTINGS_SQL, [
    lineIds,
    unique([...invoices.map((i) => i.invoiceId), ...(extra.invoiceIds ?? [])]),
  ]);
  return { cash, invoices, rows };
}

export interface LineRoom {
  id: string;
  code: string;
  sourceType: 'BANK' | 'CASH';
  left: number;
}

/** Khóa dòng tiền theo id; gọi trước khi khóa hóa đơn để cùng thứ tự với trang Sao kê. */
export function lockSettlementLines(
  manager: EntityManager,
  ids: (string | null)[],
): Promise<LineRoom[]> {
  const lineIds = unique(ids);
  if (!lineIds.length) return Promise.resolve([]);
  return manager.query(LOCK_SETTLEMENT_LINES_SQL, [lineIds]);
}

/** Như `lockSettlementLines` nhưng chỉ đọc, cho màn hình xem. */
export function readSettlementLines(
  manager: EntityManager,
  ids: (string | null)[],
): Promise<LineRoom[]> {
  const lineIds = unique(ids);
  if (!lineIds.length) return Promise.resolve([]);
  return manager.query(SETTLEMENT_LINES_SQL, [lineIds]);
}

/** Mọi khoản nợ của các phiếu dịch vụ. */
export async function readCaseDebtIds(
  manager: EntityManager,
  caseIds: string[],
): Promise<string[]> {
  if (!caseIds.length) return [];
  const rows = await manager.query<{ id: string }[]>(CASE_DEBT_IDS_SQL, [
    caseIds,
  ]);
  return rows.map((r) => r.id);
}

export interface InvoiceRoom {
  id: string;
  code: string;
  date: string | null;
  /** Phần cấn được với tiền; 0 khi hóa đơn đã hủy, thay thế hoặc phải cấn vào hóa đơn gốc. */
  left: number;
  /** Không cấn với tiền được nữa, kể cả phần vừa gỡ. */
  blocked: boolean;
}

export const roomOf = (
  lines: LineRoom[],
  invoices: InvoiceRoom[],
): NettingRoom => ({
  lineLeft: new Map(lines.map((l) => [l.id, l.left])),
  invoiceLeft: new Map(
    invoices.filter((i) => !i.blocked).map((i) => [i.id, i.left]),
  ),
});

export async function readInvoiceRoom(
  manager: EntityManager,
  ids: string[],
): Promise<InvoiceRoom[]> {
  const invoiceIds = unique(ids);
  if (!invoiceIds.length) return [];
  const rows: (NetoffInvoiceRow & { date: string | null; left: number })[] =
    await manager.query(SETTLEMENT_INVOICE_ROOM_SQL, [invoiceIds]);
  return rows.map((row) => {
    const blocked = !!invoiceNetoffBlockedReason(row);
    return {
      id: row.id,
      code: row.code || row.id,
      date: row.date,
      left: blocked ? 0 : Math.max(0, Number(row.left)),
      blocked,
    };
  });
}

import { debtInvoiceBlockedReason } from '@/v2/modules/debt-invoices-garage/rules/debt-invoices.rules';

import {
  groupSignature,
  type ReconciliationGarageCaseState,
  type ReconciliationGarageChange,
  type ReconciliationGarageCurrent,
  type ReconciliationGarageWarning,
} from './reconciliation-garage-changes.helper';
import { RECONCILIATION_GARAGE_HINTS } from './reconciliation-garage-hints';
import type { ReconciliationGarageRowError } from './reconciliation-garage-rows.helper';
import type { WorkInvoiceRequest } from './reconciliation-garage-work-changes.helper';
import {
  isReceivableCategory,
  type WorkDebt,
} from './reconciliation-garage-work.types';

const H = RECONCILIATION_GARAGE_HINTS;
const EPSILON = 0.5;
/** Phần hóa đơn còn thiếu nhỏ hơn mức này coi như đã đủ. */
const TOLERANCE = 1;

export interface WorkDebtRoom {
  outstanding: number;
  active: boolean;
  /** Phần của khoản chưa có hóa đơn. */
  invoiceNeed: number;
}

export interface WorkInvoiceMatch {
  id: string;
  sellerTaxCode: string;
  /** Phần của hóa đơn chưa cấn vào khoản nào. */
  room: number;
}

/** Hóa đơn đang gắn với hạng mục. */
export interface WorkInvoiceUse {
  linkId: string | null;
  linkType: 'IN' | 'OUT' | null;
  note: string | null;
  allocations: { id: string; amount: number }[];
}

export const workInvoiceKey = (r: WorkInvoiceRequest) =>
  `${isReceivableCategory(r.category) ? 'OUT' : 'IN'}|${r.code}`;

const add = (map: Map<string, number>, key: string, n: number) =>
  map.set(key, (map.get(key) ?? 0) + n);

const money = (n: number) =>
  Math.round(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');

const workError = (
  rowNumber: number | null,
  message: string,
  hint: string,
): ReconciliationGarageRowError => ({
  rowNumber: rowNumber ?? 0,
  message,
  hint,
  sheet: 'WORK',
});

/**
 * Phiếu mới so với số còn nợ hiện tại của khoản, cộng dồn các phiếu mới cùng lần ghi. Vượt thì là cảnh báo và đánh dấu
 * đồng ý ghi dư (người dùng phải tự chọn dòng); hoa hồng không được vượt nên là lỗi.
 */
export function checkWorkDebtRooms(
  changes: ReconciliationGarageChange[],
  rooms: Map<string, WorkDebtRoom>,
): {
  changes: ReconciliationGarageChange[];
  errors: ReconciliationGarageRowError[];
  warnings: Map<string, ReconciliationGarageWarning>;
} {
  const errors: ReconciliationGarageRowError[] = [];
  const warnings = new Map<string, ReconciliationGarageWarning>();
  const planned = new Map<string, number>();
  const kept = changes.flatMap((change) => {
    const line = change.draft?.debtLine;
    if (change.kind !== 'CREATE' || !change.draft || !line) return [change];
    const room = rooms.get(line.debtId);
    if (!room?.active) {
      errors.push(
        workError(
          change.rowNumber,
          'Khoản nợ của hạng mục này không còn hiệu lực',
          H.workDebt,
        ),
      );
      return [];
    }
    const before = planned.get(line.debtId) ?? 0;
    const left = Math.max(0, room.outstanding - before);
    const { amount } = change.draft;
    if (amount <= left + EPSILON) {
      planned.set(line.debtId, before + amount);
      return [change];
    }
    const message = `Số tiền ${money(amount)} vượt số còn nợ ${money(left)} của hạng mục`;
    if (line.partyType.startsWith('COMMISSION')) {
      errors.push(
        workError(
          change.rowNumber,
          `${message}. Hoa hồng không được chi quá số còn nợ`,
          H.workNewVoucher,
        ),
      );
      return [];
    }
    planned.set(line.debtId, before + amount);
    warnings.set(change.id, { message, hint: H.workOver });
    const debtLine = { ...line, acceptOver: true };
    return [{ ...change, draft: { ...change.draft, debtLine } }];
  });
  return { changes: kept, errors, warnings };
}

export interface WorkInvoiceContext {
  /** Người tải lên được xem hóa đơn. */
  allowed: boolean;
  matches: Map<string, WorkInvoiceMatch[]>;
  rooms: Map<string, WorkDebtRoom>;
  /** Phiếu dịch vụ → hóa đơn đang gắn. */
  linked: Map<string, Set<string>>;
  caseStates: Map<string, ReconciliationGarageCaseState>;
  current: ReconciliationGarageCurrent;
  /** Hàng có hóa đơn cũ phải gỡ (theo số hàng) → cách hóa đơn đó đang gắn. */
  uses?: Map<number, WorkInvoiceUse>;
}

/** Khoản cấn được hóa đơn; vật tư kho hoặc phiếu chưa có khoản nợ thì chỉ gắn hóa đơn vào phiếu. */
const allocatable = (debt: WorkDebt | null) =>
  !!debt &&
  !debtInvoiceBlockedReason({
    id: debt.id,
    direction: isReceivableCategory(debt.category) ? 'RECEIVABLE' : 'PAYABLE',
    partyType: debt.partyType,
    partyKey: debt.partyKey,
    originalAmount: debt.amount,
    active: true,
  });

/**
 * Hóa đơn điền vào hạng mục → LINK_ADD(INVOICE), kèm số tiền cấn vào khoản của hạng mục. Ô đang có hóa đơn thì thành
 * LINK_CHANGE hoặc LINK_REMOVE; phần hóa đơn cũ nhả ra được tính trước để hàng khác dùng lại được ngay.
 */
export function checkWorkInvoices(
  requests: WorkInvoiceRequest[],
  ctx: WorkInvoiceContext,
): {
  changes: ReconciliationGarageChange[];
  errors: ReconciliationGarageRowError[];
} {
  const changes: ReconciliationGarageChange[] = [];
  const errors: ReconciliationGarageRowError[] = [];
  const needLeft = new Map<string, number>();
  const roomLeft = new Map<string, number>();
  const linkedInFile = new Set<string>();
  const freedNeed = new Map<string, number>();
  const freedRoom = new Map<string, number>();
  const dropped = new Set<string>();
  for (const { rowNumber, caseId, debt, replaces } of requests) {
    const use = replaces && ctx.uses?.get(rowNumber);
    if (!use) continue;
    const amount = use.allocations.reduce((n, a) => n + a.amount, 0);
    add(freedRoom, replaces.invoiceId, amount);
    if (debt) add(freedNeed, debt.id, amount);
    dropped.add(`${caseId}:${replaces.invoiceId}`);
  }

  /** Lỗi của một dòng, hoặc `null` khi đã xử lý xong. */
  const handle = (r: WorkInvoiceRequest): [string, string] | null => {
    if (!ctx.allowed) {
      return [
        'Bạn không có quyền xem hóa đơn nên không gắn được',
        H.workInvoice,
      ];
    }
    if (r.category === 'COMMISSION') {
      return ['Khoản hoa hồng không cấn hóa đơn', H.workInvoice];
    }
    const state = ctx.caseStates.get(r.caseId);
    if (!state || state.isDeleted || state.status === 'CANCELLED') {
      return [`PDV ${r.caseCode} đã hủy hoặc xóa`, H.caseCancelled];
    }
    const use = ctx.uses?.get(r.rowNumber);
    if (r.replaces && !use) {
      return [
        `Hóa đơn ${r.replaces.code} không còn gắn với hạng mục này, hãy làm mới số liệu`,
        H.workInvoice,
      ];
    }
    const previous =
      r.replaces && use
        ? {
            invoiceId: r.replaces.invoiceId,
            debtId: r.debt?.id ?? null,
            ...use,
          }
        : null;
    const base = {
      id: `work:${r.rowNumber}:invoice`,
      target: 'INVOICE' as const,
      groupId: r.caseId,
      field: 'invoice',
      before: r.replaces?.code ?? null,
      current: r.replaces?.code ?? null,
      conflict: false,
      rowNumber: r.rowNumber,
      fields: null,
      caseCode: r.caseCode,
      voucherCode: null,
      draft: null,
      managementId: null,
      groupSignature: groupSignature(ctx.current, r.caseId),
      ...(previous ? { previous } : {}),
    };
    if (previous && !r.code) {
      changes.push({
        ...base,
        kind: 'LINK_REMOVE',
        entityId: previous.invoiceId,
        after: null,
      });
      return null;
    }
    const found = ctx.matches.get(workInvoiceKey(r)) ?? [];
    if (!found.length) {
      return [`Không tìm thấy hóa đơn ${r.code}`, H.workInvoice];
    }
    if (found.length > 1) {
      return [
        `Có ${found.length} hóa đơn ${r.code}, hãy thêm MST người bán vào sau mã`,
        H.workInvoice,
      ];
    }
    const [invoice] = found;
    const pair = `${r.caseId}:${invoice.id}`;
    const debt = allocatable(r.debt) ? r.debt : null;
    let amount: number | null = null;
    if (debt) {
      const room = ctx.rooms.get(debt.id);
      if (!room?.active) {
        return ['Khoản nợ của hạng mục này không còn hiệu lực', H.workDebt];
      }
      const need =
        needLeft.get(debt.id) ??
        room.invoiceNeed + (freedNeed.get(debt.id) ?? 0);
      const left =
        roomLeft.get(invoice.id) ??
        invoice.room + (freedRoom.get(invoice.id) ?? 0);
      if (need <= TOLERANCE) {
        return ['Hạng mục này đã đủ hóa đơn', H.workInvoiceFull];
      }
      if (left <= TOLERANCE) {
        return [`Hóa đơn ${r.code} đã dùng hết số tiền`, H.workInvoiceFull];
      }
      amount = Math.round(Math.min(need, left) * 100) / 100;
      needLeft.set(debt.id, need - amount);
      roomLeft.set(invoice.id, left - amount);
    } else if (
      !previous &&
      ((ctx.linked.get(r.caseId)?.has(invoice.id) && !dropped.has(pair)) ||
        linkedInFile.has(pair))
    ) {
      return null;
    }
    linkedInFile.add(pair);
    changes.push({
      ...base,
      kind: previous ? 'LINK_CHANGE' : 'LINK_ADD',
      entityId: invoice.id,
      after: r.code,
      invoiceId: invoice.id,
      linkType: isReceivableCategory(r.category) ? 'OUT' : 'IN',
      debtId: debt?.id ?? null,
      invoiceAmount: amount,
    });
    return null;
  };

  for (const request of requests) {
    const failed = handle(request);
    if (failed) errors.push(workError(request.rowNumber, ...failed));
  }
  return { changes, errors };
}

import type { KgaraCaseSettlement } from '@/kgara-api-core/entities/kgara_case_settlement.entity';
import type { DebtAllocationGarage } from '../../debts-garage/entities/debt-allocation-garage.entity';
import type { DebtGarage } from '../../debts-garage/entities/debt-garage.entity';
import { toMoney } from '@/v2/core/debts-core';
import { planLegacyReceipts } from '../helpers/legacy-receipt.planner';
import {
  byPaidOrder,
  type CommissionSource,
} from './legacy-commission-plan.helper';
import {
  planSupplierPayments,
  supplierLinesInOrder,
} from './legacy-supplier-payment.planner';

export const LEGACY_KEY = 'legacy:';

/** Một phần phân bổ LEGACY cần có: một nguồn có thể chia thành nhiều phần (KH + BH). */
export interface WantedLegacyAllocation {
  debt: DebtGarage;
  amount: number;
  /** Khóa idempotent đầy đủ: `legacy:<nguồn>:<debtId>:<amount>:<vòng>`; nguồn là settlement hoặc hoa hồng. */
  key: string;
  /** Phiếu thu chi sinh ra phần này (nếu có). */
  voucherRef: string | null;
  sourceId: string | null;
  payerType: 'KH' | 'BH';
  transDate: string | null;
}

/** Phần khóa không gồm số vòng, dùng để so phân bổ đang có với phần cần có. */
export const legacyPrefix = (key: string) => key.slice(0, key.lastIndexOf(':'));

const toIso = (d: Date | string | null | undefined): string | null =>
  d ? new Date(d).toISOString() : null;

/** Phân bổ còn hiệu lực, không phải LEGACY (ghi ở v2 hoặc thủ công). */
const isLiveNative = (a: DebtAllocationGarage) =>
  a.origin !== 'LEGACY' && !a.reversedAt && !a.reversalOfId;

/** Settlement đã có phân bổ NATIVE tương ứng (cùng id hoặc cùng phiếu v2) thì bỏ qua. */
function coveredByNative(
  s: KgaraCaseSettlement,
  allocations: DebtAllocationGarage[],
): boolean {
  return allocations.some(
    (a) =>
      isLiveNative(a) &&
      (a.id === s.id ||
        (!!s.cashflowVoucherId && a.voucherId === s.cashflowVoucherId)),
  );
}

/**
 * Bộ phân bổ LEGACY cần có của MỘT vụ việc, tính lại từ đầu theo settlement V1 hiện có:
 * - RECEIPT: chia bằng `planLegacyReceipts` (bên trả trước, phần còn lại sang dòng phải thu khác,
 *   dư sau cùng vào dòng đầu). Sức chứa = nợ gốc trừ phân bổ NATIVE còn hiệu lực.
 * - PAYMENT: trừ phần chuyển sang dòng hoa hồng (`movedFromRegular`, rút từ lần chi mới nhất), phần
 *   còn lại chia vào các dòng NCC bằng `planSupplierPayments` (vật tư kho trước, dư sang NCC gia công).
 * - Hoa hồng: các phần đã tính ở `planCommissionAllocations`.
 * Số vòng = số khóa LEGACY đã có của nguồn, nên khóa mới không trùng khóa cũ (kể cả đã đảo).
 */
export function buildWantedLegacyAllocations(input: {
  settlements: KgaraCaseSettlement[];
  debts: DebtGarage[];
  allocations: DebtAllocationGarage[];
  commissionParts?: CommissionSource[];
  movedFromRegular?: number;
}): WantedLegacyAllocation[] {
  const { debts, allocations } = input;
  const settlements = input.settlements.filter(
    (s) => !coveredByNative(s, allocations),
  );
  const byId = new Map(settlements.map((s) => [s.id, s]));
  const debtById = new Map(debts.map((d) => [d.id, d]));
  const round = (sid: string) =>
    allocations.filter((a) =>
      a.idempotencyKey.startsWith(`${LEGACY_KEY}${sid}:`),
    ).length;
  const keyOf = (sid: string, debtId: string, amount: number) =>
    `${LEGACY_KEY}${sid}:${debtId}:${amount.toFixed(2)}:${round(sid)}`;

  const receivables = debts.filter((d) => d.direction === 'RECEIVABLE');
  const nativeUsed = (debtId: string) =>
    allocations
      .filter((a) => a.debtId === debtId && isLiveNative(a))
      .reduce((sum, a) => sum + Number(a.amount), 0);

  const receiptPlan = planLegacyReceipts({
    debts: receivables.map((d) => ({
      id: d.id,
      partyType: d.partyType,
      capacity: Number(d.originalAmount) - nativeUsed(d.id),
    })),
    receipts: settlements
      .filter((s) => s.settlementType === 'RECEIPT')
      .map((s) => ({
        id: s.id,
        payerType: s.payerType === 'BH' ? 'BH' : 'KH',
        amount: Number(s.amount),
        transDate: toIso(s.transDate),
        createdAt: toIso(s.createdAt),
      })),
  });

  const fromSettlement = (
    s: KgaraCaseSettlement,
    debt: DebtGarage,
    amount: number,
  ): WantedLegacyAllocation => ({
    debt,
    amount,
    key: keyOf(s.id, debt.id, amount),
    voucherRef: s.cashflowVoucherId ?? null,
    sourceId: s.receiptNumber ?? null,
    payerType: s.payerType === 'BH' ? 'BH' : 'KH',
    transDate: s.transDate ?? null,
  });

  const wanted: WantedLegacyAllocation[] = receiptPlan.map((p) =>
    fromSettlement(
      byId.get(p.settlementId) as KgaraCaseSettlement,
      debtById.get(p.debtId) as DebtGarage,
      p.amount,
    ),
  );

  // Trừ phần chuyển sang hoa hồng từ lần chi mới nhất, rồi chia phần còn lại theo thứ tự chi.
  let moved = toMoney(input.movedFromRegular ?? 0);
  const netPayments = settlements
    .filter((s) => s.settlementType === 'PAYMENT')
    .sort(byPaidOrder)
    .reverse()
    .map((s) => {
      const take = toMoney(Math.min(moved, Number(s.amount)));
      moved = toMoney(moved - take);
      return { payment: s, amount: toMoney(Number(s.amount) - take) };
    })
    .filter((p) => p.amount > 0)
    .reverse();
  const paymentParts = planSupplierPayments({
    lines: supplierLinesInOrder(debts).map((d) => ({
      debt: d,
      capacity: Number(d.originalAmount) - nativeUsed(d.id),
    })),
    payments: netPayments,
  });
  for (const p of paymentParts)
    wanted.push(fromSettlement(p.payment, p.debt, p.amount));
  for (const part of input.commissionParts ?? []) {
    wanted.push({
      debt: part.debt,
      amount: part.amount,
      key: keyOf(part.ref, part.debt.id, part.amount),
      voucherRef: part.voucherRef,
      sourceId: part.sourceId,
      payerType: 'KH',
      transDate: part.transDate,
    });
  }
  return wanted;
}

/**
 * Tiền chi thường có thể chuyển sang dòng hoa hồng khi cần `needed`: ưu tiên phần LEGACY; thiếu thì
 * trả về các phân bổ NATIVE của phiếu chi (mới nhất trước) phải đảo để chia lại theo settlement.
 * Phân bổ thủ công không gắn phiếu được giữ nguyên.
 */
export function planRegularRelease(input: {
  settlements: KgaraCaseSettlement[];
  debts: DebtGarage[];
  allocations: DebtAllocationGarage[];
  needed: number;
}): { movable: number; releaseIds: string[] } {
  const payments = input.settlements
    .filter((s) => s.settlementType === 'PAYMENT')
    .sort(byPaidOrder)
    .reverse();
  const payableIds = new Set(
    input.debts.filter((d) => d.direction === 'PAYABLE').map((d) => d.id),
  );
  let movable = payments
    .filter((s) => !coveredByNative(s, input.allocations))
    .reduce((sum, s) => sum + Number(s.amount), 0);
  const releaseIds: string[] = [];
  for (const s of payments) {
    if (movable >= input.needed) break;
    if (!s.cashflowVoucherId || !coveredByNative(s, input.allocations))
      continue;
    const natives = input.allocations.filter(
      (a) =>
        isLiveNative(a) &&
        a.voucherId === s.cashflowVoucherId &&
        payableIds.has(a.debtId),
    );
    if (natives.length === 0) continue;
    releaseIds.push(...natives.map((a) => a.id));
    movable += Number(s.amount);
  }
  return { movable: toMoney(movable), releaseIds };
}

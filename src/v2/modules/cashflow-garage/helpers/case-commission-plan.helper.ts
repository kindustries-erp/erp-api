/**
 * Phân bổ hoa hồng theo đơn của một vụ việc (thuần, không DB). Cùng mức trần với số "đã chi" V1 và V2
 * (`legacy-case-commission.sql.ts`), mỗi loại:
 * - `WITHIN_PAID` (đã nằm trong tiền chi thường): chuyển từ dòng NCC sang dòng hoa hồng.
 * - Phiếu chi 6.1/6.2 đã chi rồi tới `OUTSIDE`: cộng thêm, tối đa phần còn lại sau `WITHIN_PAID`.
 * Chưa có dòng hoa hồng riêng thì phần cộng thêm vào dòng NCC và không chuyển gì. 6.3 không trừ dòng nào.
 */
import { toMoney } from '@/v2/core/flows/debts';
import {
  CASE_PAYABLE_COMMISSIONS,
  type CaseCommissions,
} from '../../cases-garage/rules/case-commission.rules';
import type { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import type { DebtGarage } from '../entities/debt-garage.entity';
import type { CommissionSettlementGarage } from '../entities/commission-settlement-garage.entity';
import { primarySupplierLine } from './supplier-payment.planner';

const PARTY_OF = {
  BROKER: 'COMMISSION_BROKER',
  ASSESSOR: 'COMMISSION_ASSESSOR',
} as const;

const DUE_KEY = { BROKER: 'broker', ASSESSOR: 'assessor' } as const;

export interface CommissionSource {
  /** `hh:<phiếu>` (phiếu 6.x), `out:<khoản>` (trả ngoài) hoặc `wp:<khoản>` (đã nằm trong tiền chi thường). */
  ref: string;
  debt: DebtGarage;
  amount: number;
  voucherRef: string | null;
  sourceId: string | null;
  transDate: string | null;
}

export interface CommissionPlan {
  parts: CommissionSource[];
  /** Số phải rút khỏi tiền chi thường trên dòng NCC. */
  movedFromRegular: number;
}

const text = (v: unknown): string => {
  if (v instanceof Date) return v.toISOString();
  return typeof v === 'string' ? v : '';
};

/** Cũ trước, mới sau. */
export function byPaidOrder(
  a: { id: string; transDate?: unknown; createdAt?: unknown },
  b: { id: string; transDate?: unknown; createdAt?: unknown },
): number {
  return (
    text(a.transDate).localeCompare(text(b.transDate)) ||
    text(a.createdAt).localeCompare(text(b.createdAt)) ||
    a.id.localeCompare(b.id)
  );
}

export function planCommissionAllocations(input: {
  debts: DebtGarage[];
  dues: Pick<CaseCommissions, 'broker' | 'assessor'>;
  vouchers: Array<
    Pick<
      CashflowVoucherGarage,
      | 'id'
      | 'voucherCode'
      | 'paymentContent'
      | 'amount'
      | 'transDate'
      | 'createdAt'
    >
  >;
  settlements: CommissionSettlementGarage[];
  /** Tiền chi thường tối đa có thể chuyển sang dòng hoa hồng. */
  movableRegular: number;
}): CommissionPlan {
  const payables = input.debts.filter((d) => d.direction === 'PAYABLE');
  const supplier = primarySupplierLine(payables);
  const plan: CommissionPlan = { parts: [], movedFromRegular: 0 };
  let movable = Math.max(0, toMoney(input.movableRegular));

  for (const kind of CASE_PAYABLE_COMMISSIONS) {
    const due = toMoney(input.dues[DUE_KEY[kind.settlementType]]);
    const line = payables.find(
      (d) => d.partyType === PARTY_OF[kind.settlementType],
    );
    const target = line ?? supplier;
    if (due <= 0 || !target) continue;
    const settled = input.settlements
      .filter((s) => s.commissionType === kind.settlementType)
      .sort((a, b) =>
        byPaidOrder(
          { ...a, transDate: a.paidDate },
          { ...b, transDate: b.paidDate },
        ),
      );
    const within = Math.min(
      due,
      settled
        .filter((s) => s.method === 'WITHIN_PAID')
        .reduce((sum, s) => sum + Number(s.amount), 0),
    );

    if (line) {
      let wanted = Math.min(within, movable);
      for (const s of settled.filter((x) => x.method === 'WITHIN_PAID')) {
        const take = toMoney(Math.min(wanted, Number(s.amount)));
        if (take <= 0) continue;
        plan.parts.push({
          ref: `wp:${s.id}`,
          debt: line,
          amount: take,
          voucherRef: null,
          sourceId: null,
          transDate: s.paidDate,
        });
        wanted = toMoney(wanted - take);
        movable = toMoney(movable - take);
        plan.movedFromRegular = toMoney(plan.movedFromRegular + take);
      }
    }

    const added = [
      ...input.vouchers
        .filter((v) => v.paymentContent?.trim() === kind.voucherContent)
        .sort(byPaidOrder)
        .map((v) => ({
          ref: `hh:${v.id}`,
          amount: Number(v.amount),
          voucherRef: v.id as string | null,
          sourceId: (v.voucherCode ?? null) as string | null,
          transDate: (v.transDate ?? null) as string | null,
        })),
      ...settled
        .filter((s) => s.method === 'OUTSIDE')
        .map((s) => ({
          ref: `out:${s.id}`,
          amount: Number(s.amount),
          voucherRef: null,
          sourceId: null,
          transDate: s.paidDate,
        })),
    ];
    let room = toMoney(due - within);
    for (const source of added) {
      const take = toMoney(Math.min(room, source.amount));
      if (take <= 0) continue;
      plan.parts.push({ ...source, debt: target, amount: take });
      room = toMoney(room - take);
    }
  }
  return plan;
}

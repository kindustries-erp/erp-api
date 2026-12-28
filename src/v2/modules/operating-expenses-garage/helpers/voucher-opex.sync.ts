import type { EntityManager } from 'typeorm';
import { toMoney } from '@/v2/core/flows/debts';

import {
  getOpexCategoryForContent,
  isRecordedToOpex,
  PAYMENT_CONTENT_OUTSIDE_CASE,
} from '../../cashflow-garage/rules/cashflow-payment.rules';
import { CashflowVoucherCaseSplitGarage } from '../../cashflow-garage/entities/cashflow-voucher-case-split-garage.entity';
import { OperatingExpenseGarage } from '../entities/operating-expense-garage.entity';
import { OpexSource } from '../entities/operating-expense-garage.enums';
import { resolveCostGroup } from '../rules/cost-group.rules';
import { periodStartOf } from '../rules/recurrence.rules';

/** Phần của phiếu thu chi garage V2 mà chi phí cần. */
export interface OpexSourceVoucher {
  id: string;
  voucherCode: string;
  voucherType: 'RECEIPT' | 'PAYMENT';
  status: string;
  paymentContent?: string | null;
  amount: string | number;
  transDate: string | Date;
  branchId?: string | null;
  branchIds?: string[] | null;
  createdBy?: string | null;
}

interface OpexPart {
  content: string;
  amount: number;
}

/**
 * Phần của phiếu chi vào giá vốn: cả phiếu khi nội dung là chi phí trực tiếp; nội dung có trừ công nợ thì chỉ
 * phần tiền khác của các phiếu dịch vụ, tính như "Chi ngoài phiếu dịch vụ". Không bao giờ có cả hai.
 */
async function opexPartOf(
  manager: EntityManager,
  voucher: OpexSourceVoucher,
): Promise<OpexPart | null> {
  const { voucherType, status: paymentStatus } = voucher;
  const recorded = (paymentContent?: string | null) =>
    isRecordedToOpex({ voucherType, paymentStatus, paymentContent });
  if (recorded(voucher.paymentContent))
    return {
      content: voucher.paymentContent as string,
      amount: Number(voucher.amount) || 0,
    };
  if (!recorded(PAYMENT_CONTENT_OUTSIDE_CASE)) return null;
  const splits = await manager
    .getRepository(CashflowVoucherCaseSplitGarage)
    .find({ where: { voucherId: voucher.id, isDeleted: false } });
  const amount = toMoney(
    splits.reduce((sum, s) => sum + toMoney(s.otherAmount ?? 0), 0),
  );
  return amount > 0 ? { content: PAYMENT_CONTENT_OUTSIDE_CASE, amount } : null;
}

/**
 * Dòng chi phí (giá vốn) sinh từ phiếu chi V2 đã duyệt hoặc đã chi (`opexPartOf`),
 * mỗi phiếu một dòng theo `source_cashflow_voucher_id`; phiếu không còn đủ điều kiện thì xóa mềm.
 * Dòng từng chiếu từ V1 (`KGARA_V1`) của cùng phiếu được V2 nhận lại (`NATIVE`), không nhân đôi.
 * Chạy trong transaction của phiếu.
 */
export async function syncOpexFromGarageVoucher(
  manager: EntityManager,
  voucher: OpexSourceVoucher,
  actorId: string | null = null,
): Promise<void> {
  const repo = manager.getRepository(OperatingExpenseGarage);
  const rows = await repo.find({
    where: { sourceCashflowVoucherId: voucher.id, isDeleted: false },
  });
  const part = await opexPartOf(manager, voucher);
  const category = part ? getOpexCategoryForContent(part.content) : null;

  const [current, ...extra] = category ? rows : [undefined, ...rows];
  for (const stale of extra)
    await repo.save({ ...stale, isDeleted: true, updatedBy: actorId });
  if (!part || !category) return;

  const [year, month] = String(voucher.transDate)
    .slice(0, 7)
    .split('-')
    .map(Number);
  const branchIds = voucher.branchIds?.length
    ? voucher.branchIds
    : voucher.branchId
      ? [voucher.branchId]
      : (current?.branchIds ?? []);
  await repo.save({
    ...(current ?? {
      ojAmount: '0.00',
      createdBy: voucher.createdBy ?? actorId,
    }),
    periodYear: year,
    periodMonth: month,
    periodStart: periodStartOf({ year, month }),
    categoryKey: category.categoryKey,
    categoryName: category.categoryName,
    costGroup: resolveCostGroup(category.categoryKey),
    amount: part.amount.toFixed(2),
    note: `Từ phiếu chi ${voucher.voucherCode} (${part.content})`,
    source: OpexSource.NATIVE,
    sourceCashflowVoucherId: voucher.id,
    branchIds: [...branchIds],
    updatedBy: actorId,
  });
}

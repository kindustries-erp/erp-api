import type { EntityManager } from 'typeorm';

import {
  getOpexCategoryForContent,
  isRecordedToOpex,
} from '../../cashflow-garage/rules/cashflow-payment.rules';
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

/**
 * Dòng chi phí (giá vốn) sinh từ phiếu chi V2 thuộc nhóm chi phí trực tiếp đã duyệt hoặc đã chi,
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
  const category = isRecordedToOpex({
    voucherType: voucher.voucherType,
    paymentStatus: voucher.status,
    paymentContent: voucher.paymentContent,
  })
    ? getOpexCategoryForContent(voucher.paymentContent)
    : null;

  const [current, ...extra] = category ? rows : [undefined, ...rows];
  for (const stale of extra)
    await repo.save({ ...stale, isDeleted: true, updatedBy: actorId });
  if (!category) return;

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
    amount: (Number(voucher.amount) || 0).toFixed(2),
    note: `Từ phiếu chi ${voucher.voucherCode} (${voucher.paymentContent})`,
    source: OpexSource.NATIVE,
    sourceCashflowVoucherId: voucher.id,
    branchIds: [...branchIds],
    updatedBy: actorId,
  });
}

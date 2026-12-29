import { NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';
import {
  assertGarageManagementLink,
  type ManagementRowForGarage,
} from '../services/garage-voucher-management-link.service';
import { LOCK_MANAGEMENT_FOR_GARAGE_SQL } from './garage-management-link.sql';

/**
 * Gắn, đổi, bỏ dòng tiền của phiếu trong transaction của lệnh tạo hoặc sửa phiếu.
 * `managementId`: undefined giữ nguyên, null bỏ gắn. Giữ nguyên mà lệnh sửa tăng số tiền hoặc đổi loại
 * thì kiểm lại như lúc gắn, để tổng phiếu không vượt dòng tiền; dữ liệu cũ đã vượt vẫn sửa được ô khác.
 * Gọi sau khi ghi công nợ để giữ thứ tự khóa: công nợ rồi tới dòng tiền.
 */
export async function writeVoucherManagement(
  manager: EntityManager,
  voucher: CashflowVoucherGarage,
  managementId: string | null | undefined,
  branchId: string | undefined,
  before?: { amount: number | string; voucherType: string },
): Promise<void> {
  const current = voucher.cashflowManagementId ?? null;
  const next = managementId === undefined ? current : managementId;
  if (next) {
    const changed =
      next !== current ||
      (!!before &&
        (Number(voucher.amount) > Number(before.amount) ||
          voucher.voucherType !== before.voucherType));
    if (!changed) return;
    const [row] = await manager.query<ManagementRowForGarage[]>(
      LOCK_MANAGEMENT_FOR_GARAGE_SQL,
      [next, voucher.id],
    );
    if (row)
      assertGarageManagementLink(
        { ...voucher, cashflowManagementId: null } as CashflowVoucherGarage,
        row,
        branchId,
      );
    // Dòng đang gắn đã bị xóa: không có gì để so, không chặn việc sửa phiếu.
    else if (next !== current)
      throw new NotFoundException('Không tìm thấy dòng tiền');
  }
  if (next === current) return;
  voucher.cashflowManagementId = next;
  await manager
    .getRepository(CashflowVoucherGarage)
    .update({ id: voucher.id }, { cashflowManagementId: next });
}

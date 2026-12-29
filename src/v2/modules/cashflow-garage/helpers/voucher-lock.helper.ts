import { type EntityManager, In } from 'typeorm';

import { lockCases } from '../../cases-garage/helpers/case-lock.helper';
import { CashflowVoucherGarage } from '../entities/cashflow-voucher-garage.entity';

/**
 * Lệnh đụng nhiều phiếu thu chi một lần: khóa hết phiếu có sẵn (theo id) rồi tới các phiếu dịch vụ, trước mọi
 * bước ghi, để đúng thứ tự khóa chung của `lockCases`.
 */
export async function lockVouchersAndCases(
  manager: EntityManager,
  voucherIds: ReadonlyArray<string | null | undefined>,
  caseIds: ReadonlyArray<string | null | undefined>,
): Promise<void> {
  const ids = [
    ...new Set(voucherIds.filter((id): id is string => !!id)),
  ].sort();
  if (ids.length) {
    await manager.getRepository(CashflowVoucherGarage).find({
      select: { id: true },
      where: { id: In(ids) },
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
      loadEagerRelations: false,
    });
  }
  await lockCases(manager, caseIds);
}

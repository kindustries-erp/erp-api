import type { EntityManager } from 'typeorm';

import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin } from '../entities/case-garage.enums';
import { resolveCollection, toAmount } from '../rules/case-money.rules';
import { CASE_RECEIVED_SQL } from './case-voucher-lines.sql';

/**
 * Cập nhật đã thu, còn thu lưu trên `cases_garage` của phiếu đồng bộ KGara từ phiếu thu V2, trong transaction của lệnh ghi phiếu.
 * Khóa dòng vụ việc (theo thứ tự id) trước khi cộng để hai phiếu ghi song song không đè số của nhau.
 * Cột đã sửa đè ở v2 giữ nguyên.
 */
export async function syncCaseCollection(
  manager: EntityManager,
  caseIds: ReadonlyArray<string | null | undefined>,
): Promise<void> {
  const repo = manager.getRepository(CaseGarage);
  const ids = [...new Set(caseIds.filter((id): id is string => !!id))].sort();
  for (const id of ids) {
    const kase = await repo.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    // Phiếu NATIVE lấy đã thu từ sổ nợ V2 (`native-case-debt-sync`), không tính ở đây.
    if (!kase || kase.origin !== CaseOrigin.KGARA_SYNC) continue;
    const [received]: Array<{ amount?: string }> = await manager.query(
      CASE_RECEIVED_SQL,
      [id],
    );
    const { paid, outstanding } = resolveCollection(
      kase.status,
      toAmount(kase.totalAmountWithTax),
      Number(received?.amount) || 0,
    );
    const overrides = kase.overrides ?? {};
    const patch: Partial<CaseGarage> = {};
    if (!overrides.paidAmount) patch.paidAmount = paid.toFixed(2);
    if (!overrides.outstandingAmount)
      patch.outstandingAmount = outstanding?.toFixed(2) ?? null;
    if (Object.keys(patch).length) await repo.update({ id }, patch as never);
  }
}

import { type EntityManager, In } from 'typeorm';

import { CaseGarage } from '../entities/case-garage.entity';

/**
 * Khóa các phiếu dịch vụ theo thứ tự id tới hết transaction. Mọi lệnh ghi tiền của phiếu dịch vụ khóa theo
 * MỘT thứ tự: dãy số phiếu → phiếu thu chi có sẵn → phiếu dịch vụ → khoản nợ → dòng tiền → hóa đơn.
 * Gọi hàm này trước khi đụng khoản nợ; làm ngược lại thì hai người thao tác cùng phiếu có thể khóa chéo.
 * Cấn hóa đơn khóa hóa đơn trước khoản nợ vẫn an toàn vì đã giữ khóa phiếu dịch vụ.
 */
export async function lockCases(
  manager: EntityManager,
  caseIds: ReadonlyArray<string | null | undefined>,
): Promise<void> {
  const ids = [...new Set(caseIds.filter((id): id is string => !!id))].sort();
  if (!ids.length) return;
  await manager.getRepository(CaseGarage).find({
    select: { id: true },
    where: { id: In(ids) },
    order: { id: 'ASC' },
    lock: { mode: 'pessimistic_write' },
    loadEagerRelations: false,
  });
}

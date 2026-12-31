import type { EntityManager } from 'typeorm';

import { CaseGarage } from '@/v2/modules/cases-garage/entities/case-garage.entity';
import { CaseOrigin } from '@/v2/modules/cases-garage/entities/case-garage.enums';

import type { NativeCaseDebtSource } from './native-case-debt-origin.builder';

const NATIVE_DEBT_COLUMNS: (keyof NativeCaseDebtSource)[] = [
  'id',
  'origin',
  'status',
  'completedAt',
  'isDeleted',
  'externalDeletedAt',
  'excludeFromDebt',
  'excludeFromReports',
  'branchId',
  'licensePlate',
  'customerCode',
  'customerName',
  'customerReceivableAmount',
  'insurerReceivableAmount',
  'kgaraCommissionAmount',
  'quoteDetail',
];

/**
 * Phiếu dịch vụ V2 (`origin = NATIVE`) cùng id, với các cột cần để dựng nợ; phiếu KGara hoặc
 * không có dòng `cases_garage` thì trả null (người gọi đi đường KGara cũ).
 */
export async function readNativeCaseDebtSource(
  manager: EntityManager,
  caseId: string,
): Promise<NativeCaseDebtSource | null> {
  const row = await manager.getRepository(CaseGarage).findOne({
    where: { id: caseId },
    select: NATIVE_DEBT_COLUMNS,
  });
  return row && row.origin === CaseOrigin.NATIVE ? row : null;
}

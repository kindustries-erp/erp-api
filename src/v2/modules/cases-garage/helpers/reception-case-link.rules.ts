import { ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import type { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import { ReceptionStatus } from '../entities/vehicle-reception.enums';

/** Phiếu dịch vụ còn ở bước Tiếp nhận do ERP tạo: được ghi đè dữ liệu và chuyển sang Báo giá. */
export const isPromotableIntake = (c: Pick<CaseGarage, 'origin' | 'status'>) =>
  c.origin === CaseOrigin.NATIVE && c.status === CaseStatus.INTAKE;

/** Trạng thái phiếu tiếp nhận được tạo phiếu dịch vụ: nháp hoặc đã nhận xe. */
const CAN_CREATE_CASE = [ReceptionStatus.DRAFT, ReceptionStatus.RECEIVED];

/**
 * Được tạo phiếu dịch vụ từ phiếu tiếp nhận: chưa gắn phiếu, hoặc phiếu đang gắn còn ở Tiếp nhận
 * (form tạo sẽ ghi dữ liệu lên phiếu đó và chuyển sang Báo giá).
 */
export function assertCanCreateCase(
  r: { status: ReceptionStatus; caseId: string | null },
  linked: Pick<CaseGarage, 'origin' | 'status'> | null = null,
): void {
  if (r.caseId && !(linked && isPromotableIntake(linked))) {
    throw new ConflictException('Phiếu tiếp nhận đã gắn phiếu dịch vụ');
  }
  if (!CAN_CREATE_CASE.includes(r.status)) {
    throw new ConflictException(
      'Chỉ tạo phiếu dịch vụ khi phiếu tiếp nhận còn nháp hoặc đã nhận xe',
    );
  }
}

/**
 * Mỗi lần xe vào là một phiếu tiếp nhận: một phiếu dịch vụ chỉ gắn một phiếu tiếp nhận
 * (chưa xóa, chưa hủy). Phiếu hủy không giữ chỗ.
 */
export async function assertCaseFree(
  m: EntityManager,
  caseId: string,
  exceptReceptionId: string | null,
): Promise<void> {
  const rows = (await m.query(
    `SELECT reception_no FROM vehicle_receptions_garage
      WHERE case_id = $1 AND is_deleted = false AND status <> $2
        AND ($3::uuid IS NULL OR id <> $3::uuid)
      LIMIT 1`,
    [caseId, ReceptionStatus.CANCELLED, exceptReceptionId],
  )) as Array<{ reception_no: string }>;
  if (rows.length) {
    throw new ConflictException(
      `Phiếu dịch vụ đã gắn phiếu tiếp nhận ${rows[0].reception_no}`,
    );
  }
}

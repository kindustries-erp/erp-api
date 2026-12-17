import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';

/** Phiếu tiếp nhận kèm khách garage, cố vấn và chi nhánh, dùng khi xếp và gửi tin xác nhận nhận xe. */
export interface CareReceptionRow {
  receptionId: string;
  receptionNo: string;
  status: string;
  isDeleted: boolean;
  licensePlate: string | null;
  vehicleBrandName: string | null;
  vehicleModelName: string | null;
  receivedAt: Date | null;
  advisorName: string | null;
  branchName: string | null;
  customerId: string | null;
  customerName: string | null;
  customerPhone: string | null;
}

/**
 * Tên khách lấy trên phiếu (khách có thể đặt tên khác trên từng phiếu); SĐT lấy ở hồ sơ khách garage.
 * Cố vấn = người xác nhận nhận xe. Chi nhánh lấy từ phiếu dịch vụ liên kết (phiếu tiếp nhận không có chi nhánh).
 */
const RECEPTION_SELECT = `
  SELECT
    r.id AS "receptionId", r.reception_no AS "receptionNo", r.status AS "status",
    r.is_deleted AS "isDeleted", r.license_plate AS "licensePlate",
    r.vehicle_brand_name AS "vehicleBrandName", r.vehicle_model_name AS "vehicleModelName",
    r.received_at AS "receivedAt",
    COALESCE(NULLIF(u.full_name, ''), u.email) AS "advisorName",
    b.name AS "branchName",
    gc.id AS "customerId", COALESCE(NULLIF(r.customer_name, ''), gc.name) AS "customerName",
    gc.phone AS "customerPhone"
  FROM vehicle_receptions_garage r
  LEFT JOIN garage_customers gc ON gc.id = r.customer_id AND gc.is_deleted = false
  LEFT JOIN users_management u ON u.id = r.received_by
  LEFT JOIN cases_garage c ON c.id = r.case_id
  LEFT JOIN branches_management b ON b.id = c.branch_id`;

@Injectable()
export class CareReceptionReaderService {
  async findReception(
    m: EntityManager,
    receptionId: string,
  ): Promise<CareReceptionRow | null> {
    const rows: CareReceptionRow[] = await m.query(
      `${RECEPTION_SELECT} WHERE r.id = $1`,
      [receptionId],
    );
    return rows[0] ?? null;
  }
}

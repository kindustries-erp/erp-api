import type { DataSource } from 'typeorm';
import type { WorkshopReceptionItem } from '../dto/case-progress-log.dto';
import { minutesBetween } from '../helpers/case-progress-log.mapper';

/** Trần số thẻ tiếp nhận trên board, cùng trần với xe. */
export const WORKSHOP_RECEPTION_LIMIT = 200;

/** Phiếu tiếp nhận còn chờ: chưa xóa, nháp hoặc đã nhận xe, chưa gắn phiếu dịch vụ. */
export const PENDING_RECEPTION_SQL = `is_deleted = false
        AND case_id IS NULL
        AND status IN ('DRAFT', 'RECEIVED')`;

interface ReceptionRow {
  id: string;
  reception_no: string;
  status: 'DRAFT' | 'RECEIVED';
  license_plate: string;
  customer_name: string;
  vehicle_brand_name: string | null;
  vehicle_model_name: string | null;
  customer_request: string | null;
  received_at: Date | null;
  created_at: Date;
}

/**
 * Phiếu tiếp nhận chờ báo giá cho board xưởng: nháp hoặc đã nhận xe, chưa gắn phiếu dịch vụ, chưa xóa.
 * Đọc bằng SQL thô để module cases-garage không phụ thuộc module tiếp nhận (chiều ngược đã có).
 * Phiếu tiếp nhận chưa có phân loại và chi nhánh: lọc phân loại thì trả rỗng, chi nhánh không lọc.
 */
export async function findWorkshopReceptions(
  ds: DataSource,
  q: { search?: string; classification?: string },
  now: Date,
): Promise<WorkshopReceptionItem[]> {
  if (q.classification?.trim()) return [];
  const search = q.search?.trim();
  const rows = (await ds.query(
    `SELECT id, reception_no, status, license_plate, customer_name,
            vehicle_brand_name, vehicle_model_name, customer_request,
            received_at, created_at
       FROM vehicle_receptions_garage
      WHERE ${PENDING_RECEPTION_SQL}
        AND ($1::text IS NULL
             OR reception_no ILIKE $1 OR license_plate ILIKE $1
             OR customer_name ILIKE $1 OR customer_phone ILIKE $1)
      ORDER BY COALESCE(received_at, created_at) DESC
      LIMIT ${WORKSHOP_RECEPTION_LIMIT}`,
    [search ? `%${search}%` : null],
  )) as ReceptionRow[];
  return rows.map((r) => toWorkshopReceptionItem(r, now));
}

function toWorkshopReceptionItem(
  r: ReceptionRow,
  now: Date,
): WorkshopReceptionItem {
  const receivedAt = r.received_at ? new Date(r.received_at) : null;
  const createdAt = new Date(r.created_at);
  return {
    id: r.id,
    receptionNo: r.reception_no,
    status: r.status,
    licensePlate: r.license_plate,
    customerName: r.customer_name,
    vehicleBrandName: r.vehicle_brand_name,
    vehicleModelName: r.vehicle_model_name,
    customerRequest: r.customer_request,
    receivedAt: receivedAt?.toISOString() ?? null,
    createdAt: createdAt.toISOString(),
    elapsedMinutes: minutesBetween(receivedAt ?? createdAt, now) ?? 0,
  };
}

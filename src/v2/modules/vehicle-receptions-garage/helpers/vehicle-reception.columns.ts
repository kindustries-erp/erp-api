import { TableColumnMap } from '@/common/utils/table-query';

/** Cột được phép lọc và sắp xếp (whitelist), nhận cả camelCase lẫn snake_case. */
export const RECEPTION_TABLE_COLUMNS: TableColumnMap = {
  receptionNo: { sql: 'r.receptionNo', type: 'text' },
  reception_no: { sql: 'r.receptionNo', type: 'text' },
  status: { sql: 'r.status', type: 'status' },
  bodyType: { sql: 'r.bodyType', type: 'status' },
  body_type: { sql: 'r.bodyType', type: 'status' },
  customerName: { sql: 'r.customerName', type: 'text' },
  customer_name: { sql: 'r.customerName', type: 'text' },
  customerPhone: { sql: 'r.customerPhone', type: 'text' },
  customer_phone: { sql: 'r.customerPhone', type: 'text' },
  licensePlate: { sql: 'r.licensePlate', type: 'text' },
  license_plate: { sql: 'r.licensePlate', type: 'text' },
  vehicleBrandName: { sql: 'r.vehicleBrandName', type: 'text' },
  vehicle_brand_name: { sql: 'r.vehicleBrandName', type: 'text' },
  vehicleModelName: { sql: 'r.vehicleModelName', type: 'text' },
  vehicle_model_name: { sql: 'r.vehicleModelName', type: 'text' },
  odometerKm: { sql: 'r.odometerKm', type: 'number' },
  odometer_km: { sql: 'r.odometerKm', type: 'number' },
  receivedAt: { sql: 'r.receivedAt', type: 'date' },
  received_at: { sql: 'r.receivedAt', type: 'date' },
  deliveredAt: { sql: 'r.deliveredAt', type: 'date' },
  delivered_at: { sql: 'r.deliveredAt', type: 'date' },
  createdAt: { sql: 'r.createdAt', type: 'date' },
  created_at: { sql: 'r.createdAt', type: 'date' },
  updatedAt: { sql: 'r.updatedAt', type: 'date' },
};

/** Ô tìm kiếm chung (ILIKE, nhiều từ khóa cách nhau bằng `;`). */
export const RECEPTION_SEARCH_COLUMNS = [
  'r.receptionNo',
  'r.licensePlate',
  'r.customerName',
  'r.customerPhone',
  'r.vehicleBrandName',
  'r.vehicleModelName',
];

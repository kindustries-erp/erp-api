import type { TableColumnMap } from '@/common/utils/table-query';
import { CaseStatus } from '../entities/case-garage.enums';

/** Ngày tiếp nhận hiển thị trên bảng; phiếu KGara thường chỉ có ngày phát sinh. */
export const RECEIVED_AT_SQL = 'COALESCE("c"."received_at", "c"."issued_at")';

/**
 * Ngày xếp kỳ của phiếu: phiếu Kết thúc theo ngày kết thúc, phiếu khác theo ngày tiếp nhận.
 * Xét theo `status`: phiếu KGara mở lại vẫn giữ `completed_at` cũ nên không dùng riêng cột đó.
 */
export const CASE_PERIOD_AT_SQL = `CASE WHEN "c"."status" = '${CaseStatus.COMPLETED}' THEN COALESCE("c"."completed_at", ${RECEIVED_AT_SQL}) ELSE ${RECEIVED_AT_SQL} END`;

/** Nhóm trạng thái theo thứ tự hiển thị mặc định; Tiếp nhận chung nhóm Đang làm (như `statusTab`). */
const STATUS_ORDER: Record<CaseStatus, number> = {
  [CaseStatus.QUOTED]: 1,
  [CaseStatus.INTAKE]: 2,
  [CaseStatus.IN_PROGRESS]: 2,
  [CaseStatus.COMPLETED]: 3,
  [CaseStatus.CANCELLED]: 4,
};

const WHEN = Object.entries(STATUS_ORDER)
  .map(([status, order]) => `WHEN '${status}' THEN ${order}`)
  .join(' ');

/** Khóa sắp xếp chỉ dùng ở server cho thứ tự mặc định, không phải cột của bảng. */
export const CASE_ORDER_COLUMNS: TableColumnMap = {
  statusOrder: { sql: `CASE "c"."status" ${WHEN} END`, type: 'number' },
  receivedAtOrder: { sql: RECEIVED_AT_SQL, type: 'date' },
};

/** Báo giá, Đang làm, Kết thúc, Hủy; trong nhóm phiếu mới tiếp nhận đứng trước. */
export const CASE_DEFAULT_SORT = 'statusOrder,-receivedAtOrder';

/** Số cộng vào dòng tổng: phiếu hủy tính là 0. `sql` lấy từ whitelist cột, không nhận input. */
export const countedAmountSql = (sql: string): string =>
  `CASE WHEN "c"."status" IS DISTINCT FROM '${CaseStatus.CANCELLED}' THEN COALESCE(${sql}, 0) ELSE 0 END`;

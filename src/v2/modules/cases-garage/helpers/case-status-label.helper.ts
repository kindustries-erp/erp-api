import { CaseStatus } from '../entities/case-garage.enums';

/** Tên trạng thái dự phòng, trùng tên KGara đang trả cho các phiếu khác. */
export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  [CaseStatus.INTAKE]: 'Tiếp nhận',
  [CaseStatus.QUOTED]: 'Báo giá',
  [CaseStatus.IN_PROGRESS]: 'Đang làm',
  [CaseStatus.COMPLETED]: 'Kết thúc',
  [CaseStatus.CANCELLED]: 'Phiếu hủy',
};

/** Tên hiển thị: lấy tên đã lưu; phiếu thiếu tên thì suy từ `status`. Không ghi ngược vào DB. */
export const caseStatusName = (
  statusName: string | null | undefined,
  status: string | null | undefined,
): string | null =>
  statusName?.trim() ||
  (status ? (CASE_STATUS_LABELS[status as CaseStatus] ?? null) : null);

const WHEN = Object.entries(CASE_STATUS_LABELS)
  .map(([status, label]) => `WHEN '${status}' THEN '${label}'`)
  .join(' ');

/** Cùng quy tắc cho SQL để lọc, sắp xếp khớp tên đang hiển thị. Không nhận input người dùng. */
export const caseStatusNameSql = (alias: string): string =>
  `COALESCE(NULLIF(TRIM("${alias}"."status_name"), ''), CASE "${alias}"."status" ${WHEN} END)`;

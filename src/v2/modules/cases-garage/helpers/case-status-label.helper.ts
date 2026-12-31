import { CaseStatus } from '../entities/case-garage.enums';

/** Tên hiển thị của từng trạng thái, trùng tên KGara. */
export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  [CaseStatus.INTAKE]: 'Tiếp nhận',
  [CaseStatus.QUOTED]: 'Báo giá',
  [CaseStatus.IN_PROGRESS]: 'Đang làm',
  [CaseStatus.COMPLETED]: 'Kết thúc',
  [CaseStatus.CANCELLED]: 'Phiếu hủy',
};

/**
 * Tên hiển thị luôn theo `status` đang hiệu lực. Cột `status_name` là tên gốc của KGara, không đổi khi
 * phiếu đồng bộ được chuyển trạng thái ở v2, nên chỉ dùng khi `status` không có trong bảng nhãn.
 */
export const caseStatusName = (
  statusName: string | null | undefined,
  status: string | null | undefined,
): string | null =>
  (status ? CASE_STATUS_LABELS[status as CaseStatus] : undefined) ??
  (statusName?.trim() || null);

const WHEN = Object.entries(CASE_STATUS_LABELS)
  .map(([status, label]) => `WHEN '${status}' THEN '${label}'`)
  .join(' ');

/** Cùng quy tắc cho SQL để lọc, sắp xếp khớp tên đang hiển thị. Không nhận input người dùng. */
export const caseStatusNameSql = (alias: string): string =>
  `COALESCE(CASE "${alias}"."status" ${WHEN} END, NULLIF(TRIM("${alias}"."status_name"), ''))`;

import { toVnWall } from '@/v2/core/platform/base/helpers/vn-time.util';
import type { CaseListItem } from '../dto/case-list.types';
import { caseStatusName } from '../helpers/case-status-label.helper';

/**
 * Ô ngày kiểu ngày thật (lọc, pivot được). ExcelJS ghi theo thành phần UTC nên đưa giờ tường VN
 * vào UTC; kết quả không phụ thuộc múi giờ máy chủ.
 */
export function excelDate(
  value: string | Date | null | undefined,
  withTime = false,
): Date | null {
  if (!value) return null;
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return null;
  const wall = toVnWall(instant);
  if (!withTime) wall.setUTCHours(0, 0, 0, 0);
  else wall.setUTCSeconds(0, 0);
  return wall;
}

export const text = (v: string | null | undefined): string => v?.trim() || '—';

const CLASSIFICATION_LABELS: Record<string, string> = {
  KY_GUI_NOI_BO: 'Ký gửi nội bộ',
  SUA_CHUA_CHUNG: 'Sửa chữa chung',
  OJ: 'Xe ngoài (OJ)',
  OJ_NGOAI: 'Xe ngoài (OJ)',
  KHAC: 'Khác',
};

export function classificationLabel(
  c: Pick<CaseListItem, 'classification' | 'category' | 'ojHasInvoice'>,
): string {
  if (!c.classification) return '—';
  const label =
    c.category?.name?.trim() ||
    CLASSIFICATION_LABELS[c.classification] ||
    c.classification;
  return c.ojHasInvoice ? `${label} · Có hóa đơn` : label;
}

export const statusLabel = (
  c: Pick<CaseListItem, 'statusName' | 'status'>,
): string => caseStatusName(c.statusName, c.status) ?? c.status;

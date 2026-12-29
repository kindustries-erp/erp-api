import { formatExportTimestamp } from '@/v2/core/engines/export-jobs';
import type { ExportCasesDto } from '../dto/case-export.dto';

const PREFIX = 'Bang_ke_phieu_dich_vu';
const PROFIT_PREFIX = 'Bao_cao_loi_nhuan_chi_tiet';

const CLASSIFICATION_LABELS: Record<string, string> = {
  KY_GUI_NOI_BO: 'Ky_gui_noi_bo',
  SUA_CHUA_CHUNG: 'Sua_chua_chung',
  OJ: 'OJ',
  OJ_NGOAI: 'OJ',
  KHAC: 'Khac',
};

const classificationLabel = (code: string | undefined): string =>
  !code || code === 'ALL'
    ? 'Tat_ca_phan_loai'
    : (CLASSIFICATION_LABELS[code] ?? code.replace(/[^a-zA-Z0-9_-]/g, '_'));

/**
 * Tên file xuất vụ việc, cùng mẫu với màn V1. Chỉ gồm ký tự an toàn vì được đưa vào header
 * `Content-Disposition`.
 */
export function buildCaseExportFileName(
  dto: ExportCasesDto,
  now: Date = new Date(),
): string {
  const timestamp = formatExportTimestamp(now);
  if (dto.template === 'profit') {
    const range = [dto.date_from, dto.date_to].filter(Boolean).join('_');
    return `${[PROFIT_PREFIX, range, timestamp].filter(Boolean).join('_')}.xlsx`;
  }
  if (dto.mode === 'by-current-filter') {
    return `${PREFIX}_theo_bo_loc_${timestamp}.xlsx`;
  }
  const status = dto.status === 'all' ? 'Tat_ca_trang_thai' : 'Ket_thuc';
  return `${PREFIX}_${classificationLabel(dto.classification)}_${status}_${timestamp}.xlsx`;
}

import { formatExportTimestamp } from '@/v2/core/engines/export-jobs';
import {
  PERIOD_REPORT_SECTION_KEYS,
  type PeriodReportSectionKey,
} from '../dto/period-report.types';

/** Nhãn mục trong tên file, cùng V1 (`garage-export-jobs.service.ts`). */
const SECTION_FILE_LABEL: Record<PeriodReportSectionKey, string> = {
  overview: 'Tong_quan',
  pnl: 'Loi_nhuan',
  casePnl: 'Theo_doi_lai_lo',
  debts: 'Cong_no',
  receivables: 'Phai_thu',
  payables: 'Phai_chi',
  overdue: 'No_qua_han',
  cashflow: 'Thu_chi',
};

const compact = (day?: string) => (day ? day.replace(/-/g, '') : '');

/**
 * Tên file báo cáo kỳ cùng mẫu V1: `Bao_cao_Garage_[mục_][yyyymmdd-yyyymmdd_]<thời điểm>.xlsx`.
 * Đủ 6 mục thì không ghi nhãn mục. `sections` đã theo thứ tự chuẩn. Chỉ ký tự an toàn cho header.
 */
export function buildPeriodReportFileName(
  sections: readonly PeriodReportSectionKey[],
  from?: string,
  to?: string,
  now: Date = new Date(),
): string {
  const all = PERIOD_REPORT_SECTION_KEYS.every((k) => sections.includes(k));
  const label = all
    ? ''
    : `${sections.map((k) => SECTION_FILE_LABEL[k]).join('_')}_`;
  const period = from || to ? `${compact(from)}-${compact(to)}_` : '';
  return `Bao_cao_Garage_${label}${period}${formatExportTimestamp(now)}.xlsx`;
}

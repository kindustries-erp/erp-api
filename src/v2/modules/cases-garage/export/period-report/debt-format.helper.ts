import type { GarageDebtExportRow } from './debt-export.types';

/** Thông tin kỳ ghi ở đầu sheet. */
export interface DebtPeriodMeta {
  /** `YYYY-MM-DD`; thiếu thì hiển thị "Tất cả". */
  dateFrom?: string;
  dateTo?: string;
  /** Ngày xuất file: số dư và tuổi nợ được tính đến ngày này. */
  asOfDate?: Date;
  branchLabel?: string;
}

/**
 * Bản đồ màu sắc chuẩn hóa cho 4 khoảng tuổi nợ trong Excel,
 * khớp 100% với nhận diện màu sắc Tailwind trên Web:
 * - 0-30 ngày: Emerald (Xanh lá)
 * - 31-60 ngày: Amber (Vàng hổ phách)
 * - 61-90 ngày: Orange (Cam)
 * - >90 ngày: Rose (Đỏ)
 */
export const AGING_EXCEL_COLOR_MAP: Record<
  'aging0_30' | 'aging31_60' | 'aging61_90' | 'agingOver90',
  {
    header: { fill: string; font: string };
    data: { fill: string; font: string; bold?: boolean };
    summaryFont: string;
  }
> = {
  aging0_30: {
    header: { fill: 'FFD1FAE5', font: 'FF065F46' }, // Emerald-100 / Emerald-800
    data: { fill: 'FFF0FDF4', font: 'FF047857' }, // Emerald-50 / Emerald-700
    summaryFont: 'FF047857',
  },
  aging31_60: {
    header: { fill: 'FFFEF3C7', font: 'FF92400E' }, // Amber-100 / Amber-800
    data: { fill: 'FFFFFBEB', font: 'FF92400E' }, // Amber-50 / Amber-800
    summaryFont: 'FF92400E',
  },
  aging61_90: {
    header: { fill: 'FFFFEDD5', font: 'FF9A3412' }, // Orange-100 / Orange-800
    data: { fill: 'FFFFF7ED', font: 'FFC2410C' }, // Orange-50 / Orange-700
    summaryFont: 'FFC2410C',
  },
  agingOver90: {
    header: { fill: 'FFFFE4E6', font: 'FF9F1239' }, // Rose-100 / Rose-800
    data: { fill: 'FFFFF1F2', font: 'FFBE123C', bold: true }, // Rose-50 / Rose-700
    summaryFont: 'FFBE123C',
  },
};

/** dd/MM/yyyy; trả chuỗi rỗng khi không có/không hợp lệ. */
export function formatDebtExportDate(value?: string | Date | null): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}

const shorten = (text: string, max = 32) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

/** Nhãn một dòng top: biển số (nếu có) + tên đối tượng. */
export function debtRowLabel(row: GarageDebtExportRow): string {
  const plate = row.licensePlate || '(chưa có BKS)';
  return shorten(`${plate} - ${row.partnerName || row.partnerCode || ''}`);
}

/** Dòng `Kỳ:`; nếu có `asOfDate` thì ghi rõ số dư và tuổi nợ tính đến ngày xuất. */
export const formatPeriod = (meta: DebtPeriodMeta) => {
  const period =
    meta.dateFrom || meta.dateTo
      ? `Kỳ: ${formatDebtExportDate(meta.dateFrom) || '...'} - ${formatDebtExportDate(meta.dateTo) || '...'}`
      : 'Kỳ: Tất cả';
  return meta.asOfDate
    ? `${period} · Số dư, tuổi nợ tính đến ${formatDebtExportDate(meta.asOfDate)}`
    : period;
};

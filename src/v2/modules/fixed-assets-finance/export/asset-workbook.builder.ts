import * as ExcelJS from 'exceljs';
import type { FixedAssetResponseDto } from '../dto/fixed-asset-response.dto';

type Cell = string | number | null;

interface AssetColumn {
  header: string;
  width: number;
  money?: boolean;
  value: (row: FixedAssetResponseDto, index: number) => Cell;
}

const MONEY_FMT = '#,##0;[Red]-#,##0';
const HEADER_ROW = 3;

const CLASS_LABEL = {
  FIXED_ASSET: 'Tài sản cố định',
  TOOL: 'Công cụ dụng cụ',
};
const STATUS_LABEL = {
  DRAFT: 'Chưa sử dụng',
  IN_USE: 'Đang sử dụng',
  DISPOSED: 'Đã thanh lý',
};

const vnDay = (day: string | null) =>
  day ? day.split('-').reverse().join('/') : null;

const COLUMNS: AssetColumn[] = [
  { header: 'STT', width: 6, value: (_r, i) => i + 1 },
  { header: 'Mã tài sản', width: 20, value: (r) => r.assetCode },
  { header: 'Tên tài sản', width: 36, value: (r) => r.name },
  { header: 'Loại', width: 18, value: (r) => CLASS_LABEL[r.assetClass] },
  { header: 'Nhóm', width: 26, value: (r) => r.categoryName },
  { header: 'Chi nhánh', width: 18, value: (r) => r.branchName },
  {
    header: 'Hóa đơn',
    width: 10,
    value: (r) => (r.invoiceFlag ? 'Có' : 'Không'),
  },
  { header: 'Trạng thái', width: 16, value: (r) => STATUS_LABEL[r.status] },
  { header: 'Ngày sử dụng', width: 14, value: (r) => vnDay(r.inUseDate) },
  { header: 'Số tháng', width: 10, value: (r) => r.months },
  { header: 'Đã trích (tháng)', width: 14, value: (r) => r.chargedMonths },
  { header: 'Giá gốc', width: 18, money: true, value: (r) => r.originalCost },
  {
    header: 'Hao mòn lũy kế',
    width: 18,
    money: true,
    value: (r) => r.accumulated,
  },
  {
    header: 'Giá trị còn lại',
    width: 18,
    money: true,
    value: (r) => r.remaining,
  },
  {
    header: 'Mức trích tháng',
    width: 18,
    money: true,
    value: (r) => r.monthlyAmount,
  },
  { header: 'Người giữ', width: 22, value: (r) => r.holderName },
  { header: 'Vị trí', width: 22, value: (r) => r.location },
  { header: 'Số máy', width: 18, value: (r) => r.serialNo },
  { header: 'Đơn mua', width: 20, value: (r) => r.orderNo },
];

/** Sổ tài sản: dòng 1 tiêu đề, dòng 3 tên cột, dữ liệu từ dòng 4, dòng cuối là tổng. */
export async function buildAssetWorkbook(
  rows: FixedAssetResponseDto[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('So_tai_san', {
    views: [{ state: 'frozen', ySplit: HEADER_ROW }],
  });
  ws.columns = COLUMNS.map((c) => ({ width: c.width }));
  ws.getCell(1, 1).value = 'Sổ tài sản cố định và công cụ dụng cụ';
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  ws.getRow(HEADER_ROW).values = COLUMNS.map((c) => c.header);
  ws.getRow(HEADER_ROW).font = { bold: true };
  rows.forEach((row, i) => {
    ws.getRow(HEADER_ROW + 1 + i).values = COLUMNS.map((c) => c.value(row, i));
  });
  const last = HEADER_ROW + rows.length;
  const total = ws.getRow(last + 1);
  total.font = { bold: true };
  total.getCell(1).value = 'Tổng';
  COLUMNS.forEach((c, i) => {
    if (!c.money) return;
    const column = ws.getColumn(i + 1);
    column.numFmt = MONEY_FMT;
    const result = rows.reduce((s, r) => s + Number(c.value(r, 0) ?? 0), 0);
    total.getCell(i + 1).value = rows.length
      ? {
          formula: `SUM(${column.letter}${HEADER_ROW + 1}:${column.letter}${last})`,
          result,
        }
      : 0;
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

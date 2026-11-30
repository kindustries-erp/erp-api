/**
 * File Excel "danh sách kiểm" hoa hồng theo đơn cho kế toán điền (bước `split`) và đọc lại file đã điền
 * (bước `import`) theo tên sheet và tiêu đề cột ở đây; hai cột khóa (`case_id`, `loai`) ẩn, không được sửa.
 */
import * as ExcelJS from 'exceljs';
import type {
  ReviewReason,
  SplitDecision,
} from './legacy-commission-split.plan';
import type { ReviewSheetRow } from './legacy-commission-import.plan';

export const REVIEW_SHEET = 'Danh sách kiểm';
export const AUTO_SPLIT_SHEET = 'Tự tách (chỉ xem)';

export const REVIEW_OUTCOMES = [
  'CHƯA TRẢ',
  'ĐÃ TRẢ TRONG TIỀN ĐÃ CHI',
  'ĐÃ TRẢ NGOÀI',
] as const;

export const TYPE_LABEL = {
  BROKER: 'HH môi giới',
  ASSESSOR: 'HH giám định viên',
  GENERAL: 'HH chung',
} as const;

export const REASON_LABEL: Record<ReviewReason, string> = {
  GENERAL_UNKNOWN:
    'HH chung không nằm trong công nợ cũ, không biết đã trả chưa',
  UNPAID: 'Phiếu chưa chi đồng nào',
  PARTIAL: 'Phiếu mới chi một phần chi phí phải trả',
  NO_LEDGER: 'Đã chi đủ nhưng sổ nợ không có dòng phải trả',
  LEDGER_OPEN: 'Đã chi đủ nhưng sổ nợ còn số phải trả',
  SUPPLIER_OVERPAID: 'Tiền đã chi lớn hơn chi phí phải trả (NCC trả dư)',
  REGULAR_SHORT: 'Tiền chi thường không đủ chứa phần hoa hồng',
};

export const REVIEW_COLUMNS = [
  { key: 'caseId', header: 'case_id', width: 38, hidden: true },
  { key: 'type', header: 'loai', width: 10, hidden: true },
  { key: 'code', header: 'Mã phiếu', width: 20 },
  { key: 'plate', header: 'Biển số', width: 13 },
  { key: 'completedOn', header: 'Ngày hoàn thành', width: 14 },
  { key: 'typeLabel', header: 'Loại HH', width: 18 },
  { key: 'due', header: 'Số tiền HH', width: 14, money: true },
  { key: 'remaining', header: 'HH còn lại', width: 14, money: true },
  { key: 'payableCost', header: 'Chi phí phải trả', width: 16, money: true },
  { key: 'regularPaid', header: 'Đã chi thường', width: 15, money: true },
  {
    key: 'commissionVoucherPaid',
    header: 'Phiếu chi HH',
    width: 14,
    money: true,
  },
  { key: 'ledgerBalance', header: 'Sổ nợ còn', width: 14, money: true },
  { key: 'overpaid', header: 'Chi dư', width: 13, money: true },
  { key: 'reason', header: 'Lý do', width: 48 },
  { key: 'outcome', header: 'Kết quả', width: 26, input: true },
  { key: 'paidDate', header: 'Ngày trả', width: 13, input: true },
  { key: 'note', header: 'Ghi chú', width: 30, input: true },
] as const;

const GUIDE = [
  'Mỗi dòng là một loại hoa hồng của một phiếu dịch vụ hoàn thành từ 01/07/2026 mà hệ thống không tự xác định được đã trả hay chưa.',
  'Cột "Kết quả" chọn một trong ba giá trị:',
  '  CHƯA TRẢ: giữ là còn phải trả.',
  '  ĐÃ TRẢ TRONG TIỀN ĐÃ CHI: hoa hồng đã nằm trong tiền chi cho phiếu; tách ra, tổng đã trả không đổi.',
  '  ĐÃ TRẢ NGOÀI: đã trả ngoài các phiếu chi; cộng thêm vào đã trả, không tạo phiếu chi, không đổi quỹ và P&L.',
  'Để trống "Kết quả" nghĩa là chưa trả. "Ngày trả" theo dạng dd/mm/yyyy (hoặc yyyy-mm-dd). Không sửa, xóa hay thêm cột.',
  'Dòng "NCC trả dư" (Loại HH trống) chỉ để xem: ghi chú nếu cần, không chọn Kết quả.',
];

function addSheet(wb: ExcelJS.Workbook, name: string, inputs: boolean) {
  const columns = REVIEW_COLUMNS.filter((c) => inputs || !('input' in c));
  const ws = wb.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 1, xSplit: 4 }],
  });
  ws.columns = columns.map((c) => ({
    key: c.key,
    header: c.header,
    width: c.width,
    hidden: 'hidden' in c && c.hidden,
    style: 'money' in c && c.money ? { numFmt: '#,##0' } : undefined,
  }));
  ws.getRow(1).font = { bold: true };
  ws.autoFilter = { from: 'A1', to: { row: 1, column: columns.length } };
  return ws;
}

const cells = (d: SplitDecision) => ({
  ...d,
  type: d.type ?? '',
  typeLabel: d.type ? TYPE_LABEL[d.type] : 'NCC trả dư',
  reason: d.reason ? REASON_LABEL[d.reason] : '',
});

/**
 * Sheet "Danh sách kiểm" (dòng `REVIEW`, kế toán điền) và sheet chỉ xem các khoản sẽ tự tách, số
 * tiền ở cột "HH còn lại".
 */
export async function buildReviewWorkbook(
  rows: SplitDecision[],
  meta: { database: string; batchId: string; createdAt: string },
  autoRows: SplitDecision[] = [],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'erp-api fix-garage-commission';
  const ws = addSheet(wb, REVIEW_SHEET, true);

  const outcomeCol = REVIEW_COLUMNS.findIndex((c) => c.key === 'outcome') + 1;
  for (const d of rows) {
    const row = ws.addRow(cells(d));
    if (d.type) {
      row.getCell(outcomeCol).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`"${REVIEW_OUTCOMES.join(',')}"`],
      };
    }
  }

  const auto = addSheet(wb, AUTO_SPLIT_SHEET, false);
  autoRows.forEach((d) => auto.addRow(cells(d)));

  const guide = wb.addWorksheet('Hướng dẫn');
  guide.getColumn(1).width = 120;
  [
    ...GUIDE,
    '',
    `DB: ${meta.database} · batch: ${meta.batchId} · tạo lúc ${meta.createdAt}`,
  ].forEach((line) => guide.addRow([line]));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Đọc sheet "Danh sách kiểm" đã điền; tìm cột theo tiêu đề, thiếu cột bắt buộc thì báo lỗi. */
export async function readReviewWorkbook(
  buffer: Buffer,
): Promise<ReviewSheetRow[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.getWorksheet(REVIEW_SHEET);
  if (!ws) throw new Error(`Không thấy sheet "${REVIEW_SHEET}".`);
  const headers = (ws.getRow(1).values as unknown[]).map((v) =>
    typeof v === 'string' ? v.trim() : '',
  );
  const col = (key: (typeof REVIEW_COLUMNS)[number]['key']) => {
    const header = REVIEW_COLUMNS.find((c) => c.key === key)!.header;
    const index = headers.indexOf(header);
    if (index < 1) throw new Error(`Sheet thiếu cột "${header}".`);
    return index;
  };
  const cols = {
    caseId: col('caseId'),
    type: col('type'),
    code: col('code'),
    outcome: col('outcome'),
    paidDate: col('paidDate'),
    note: col('note'),
  };
  const text = (v: ExcelJS.CellValue) => {
    if (v === null || v === undefined) return '';
    if (typeof v === 'object' && 'richText' in v) {
      return v.richText
        .map((t) => t.text)
        .join('')
        .trim();
    }
    if (typeof v === 'object' && 'text' in v) return String(v.text).trim();
    if (typeof v === 'object' && 'result' in v) {
      return v.result === undefined || typeof v.result === 'object'
        ? ''
        : String(v.result).trim();
    }
    if (v instanceof Date || typeof v === 'object') return '';
    return String(v).trim();
  };
  const rows: ReviewSheetRow[] = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const caseId = text(row.getCell(cols.caseId).value);
    if (!caseId) return;
    const date = row.getCell(cols.paidDate).value;
    rows.push({
      row: n,
      caseId,
      type: text(row.getCell(cols.type).value),
      code: text(row.getCell(cols.code).value),
      outcome: text(row.getCell(cols.outcome).value),
      paidDate: date instanceof Date ? date : text(date) || null,
      note: text(row.getCell(cols.note).value),
    });
  });
  return rows;
}

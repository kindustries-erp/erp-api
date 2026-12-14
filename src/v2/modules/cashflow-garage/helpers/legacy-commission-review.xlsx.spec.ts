import * as ExcelJS from 'exceljs';
import {
  AUTO_SPLIT_SHEET,
  buildReviewWorkbook,
  REVIEW_COLUMNS,
  REVIEW_SHEET,
} from './legacy-commission-review.xlsx';
import type { SplitDecision } from './legacy-commission-split.plan';

const row = (over: Partial<SplitDecision>): SplitDecision => ({
  caseId: '11111111-1111-1111-1111-111111111111',
  code: 'GR-PDV2610-0004',
  plate: '30A-1',
  completedOn: '2026-10-05',
  type: 'GENERAL',
  status: 'REVIEW',
  reason: 'GENERAL_UNKNOWN',
  due: 9_302_000,
  settled: 0,
  remaining: 9_302_000,
  payableCost: 50_000_000,
  regularPaid: 50_000_000,
  commissionVoucherPaid: 0,
  ledgerBalance: 0,
  overpaid: 0,
  ...over,
});

async function load(rows: SplitDecision[], autoRows: SplitDecision[] = []) {
  const buf = await buildReviewWorkbook(
    rows,
    {
      database: 'erp_greenway_test',
      batchId: 'split-1',
      createdAt: '2026-11-30T00:00:00Z',
    },
    autoRows,
  );
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  return wb;
}

describe('buildReviewWorkbook', () => {
  it('ghi tiêu đề, khóa ẩn, số tiền và danh sách chọn Kết quả', async () => {
    const wb = await load([
      row({}),
      row({ type: null, reason: 'SUPPLIER_OVERPAID', overpaid: 377_400 }),
    ]);
    const ws = wb.getWorksheet(REVIEW_SHEET)!;
    expect(ws.getRow(1).values).toEqual([
      undefined,
      ...REVIEW_COLUMNS.map((c) => c.header),
    ]);
    expect(ws.getColumn(1).hidden).toBe(true);
    expect(ws.getColumn(2).hidden).toBe(true);

    const col = (key: string) =>
      REVIEW_COLUMNS.findIndex((c) => c.key === key) + 1;
    const general = ws.getRow(2);
    expect(general.getCell(col('type')).value).toBe('GENERAL');
    expect(general.getCell(col('typeLabel')).value).toBe('HH chung');
    expect(general.getCell(col('due')).value).toBe(9_302_000);
    expect(general.getCell(col('outcome')).dataValidation?.formulae).toEqual([
      '"CHƯA TRẢ,ĐÃ TRẢ TRONG TIỀN ĐÃ CHI,ĐÃ TRẢ NGOÀI"',
    ]);

    const overpaid = ws.getRow(3);
    expect(overpaid.getCell(col('typeLabel')).value).toBe('NCC trả dư');
    expect(overpaid.getCell(col('overpaid')).value).toBe(377_400);
    expect(overpaid.getCell(col('outcome')).dataValidation?.type).toBe(
      undefined,
    );
    expect(wb.getWorksheet('Hướng dẫn')!.rowCount).toBeGreaterThan(5);
  });

  it('sheet tự tách chỉ có cột xem, không có cột nhập', async () => {
    const wb = await load(
      [],
      [row({ type: 'BROKER', status: 'AUTO_SPLIT', reason: null })],
    );
    const auto = wb.getWorksheet(AUTO_SPLIT_SHEET)!;
    const headers = auto.getRow(1).values as string[];
    expect(headers).not.toContain('Kết quả');
    expect(headers).toContain('HH còn lại');
    expect(auto.getRow(2).getCell(6).value).toBe('HH môi giới');
    expect(wb.getWorksheet(REVIEW_SHEET)!.rowCount).toBe(1);
  });
});

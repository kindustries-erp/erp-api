import * as ExcelJS from 'exceljs';
import {
  parsePaidDate,
  planImport,
  type ReviewSheetRow,
} from './legacy-commission-import.plan';
import {
  buildReviewWorkbook,
  readReviewWorkbook,
  REVIEW_COLUMNS,
  REVIEW_SHEET,
} from './legacy-commission-review.xlsx';
import type { SplitDecision } from './legacy-commission-split.plan';

const decision = (over: Partial<SplitDecision> = {}): SplitDecision => ({
  caseId: 'c1',
  code: 'GR-PDV2610-0004',
  plate: null,
  completedOn: '2026-10-05',
  type: 'GENERAL',
  status: 'REVIEW',
  reason: 'GENERAL_UNKNOWN',
  due: 9_302_000,
  settled: 0,
  remaining: 9_302_000,
  payableCost: 0,
  regularPaid: 0,
  commissionVoucherPaid: 0,
  ledgerBalance: 0,
  overpaid: 0,
  ...over,
});

const sheet = (over: Partial<ReviewSheetRow> = {}): ReviewSheetRow => ({
  row: 2,
  caseId: 'c1',
  type: 'GENERAL',
  code: 'GR-PDV2610-0004',
  outcome: '',
  paidDate: null,
  note: '',
  ...over,
});

const status = (
  rows: ReviewSheetRow[],
  ds = [decision()],
  done = new Set<string>(),
) => planImport(rows, ds, done).map((i) => i.status);

describe('planImport', () => {
  it('ĐÃ TRẢ NGOÀI → OUTSIDE, ĐÃ TRẢ TRONG TIỀN ĐÃ CHI → WITHIN_PAID, số tiền lấy từ phân loại hiện tại', () => {
    const [outside] = planImport(
      [
        sheet({
          outcome: 'đã trả ngoài',
          paidDate: '05/10/2026',
          note: ' tiền mặt ',
        }),
      ],
      [decision({ remaining: 9_000_000 })],
      new Set(),
    );
    expect(outside.insert).toEqual({
      caseId: 'c1',
      type: 'GENERAL',
      method: 'OUTSIDE',
      amount: 9_000_000,
      paidDate: '2026-10-05',
      note: 'tiền mặt',
    });
    const [within] = planImport(
      [sheet({ outcome: 'ĐÃ TRẢ TRONG TIỀN ĐÃ CHI' })],
      [decision()],
      new Set(),
    );
    expect(within.insert?.method).toBe('WITHIN_PAID');
    expect(within.insert?.paidDate).toBeNull();
  });

  it('trống hoặc CHƯA TRẢ không ghi; dòng NCC trả dư để trống là bình thường', () => {
    expect(
      status(
        [
          sheet(),
          sheet({ type: 'BROKER', outcome: 'CHƯA TRẢ' }),
          sheet({ type: '', caseId: 'c2' }),
        ],
        [decision(), decision({ type: 'BROKER' })],
      ),
    ).toEqual(['UNPAID', 'UNPAID', 'UNPAID']);
  });

  it('từ chối giá trị lạ, ngày sai, dòng trùng, khóa không có, dòng chỉ xem có Kết quả', () => {
    expect(
      status(
        [
          sheet({ outcome: 'ĐÃ TRẢ' }),
          sheet({
            type: 'BROKER',
            outcome: 'ĐÃ TRẢ NGOÀI',
            paidDate: '31/02/2026',
          }),
          sheet({ caseId: 'c9', type: 'ASSESSOR', outcome: 'ĐÃ TRẢ NGOÀI' }),
          sheet({ type: '', caseId: 'c3', outcome: 'ĐÃ TRẢ NGOÀI' }),
          sheet({ outcome: 'ĐÃ TRẢ NGOÀI' }),
        ],
        [decision(), decision({ type: 'BROKER' })],
      ),
    ).toEqual([
      'BAD_OUTCOME',
      'BAD_DATE',
      'UNKNOWN_KEY',
      'INFO_ROW_FILLED',
      'DUPLICATE',
    ]);
  });

  it('loại đã xong sau khi xuất file hoặc đã nạp đợt trước thì bỏ qua', () => {
    const filled = [sheet({ outcome: 'ĐÃ TRẢ NGOÀI' })];
    expect(
      status(filled, [decision({ status: 'DONE', remaining: 0 })]),
    ).toEqual(['ALREADY_DONE']);
    expect(status(filled, [decision()], new Set(['c1|GENERAL']))).toEqual([
      'ALREADY_IMPORTED',
    ]);
  });
});

describe('parsePaidDate', () => {
  it('nhận Date, dd/mm/yyyy, yyyy-mm-dd, trống; sai thì undefined', () => {
    expect(parsePaidDate(new Date(Date.UTC(2026, 9, 5)))).toBe('2026-10-05');
    expect(parsePaidDate('5/1/2026')).toBe('2026-01-05');
    expect(parsePaidDate('')).toBeNull();
    expect(parsePaidDate('2026-10-05')).toBe('2026-10-05');
    expect(parsePaidDate('2026-02-30')).toBeUndefined();
    expect(parsePaidDate('10-05-2026')).toBeUndefined();
  });
});

describe('readReviewWorkbook', () => {
  it('đọc lại file đã điền theo tiêu đề cột', async () => {
    const buf = await buildReviewWorkbook([decision()], {
      database: 'db',
      batchId: 'b',
      createdAt: 'now',
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.getWorksheet(REVIEW_SHEET)!;
    const col = (key: string) =>
      REVIEW_COLUMNS.findIndex((c) => c.key === key) + 1;
    ws.getRow(2).getCell(col('outcome')).value = 'ĐÃ TRẢ NGOÀI';
    ws.getRow(2).getCell(col('paidDate')).value = '05/10/2026';
    ws.getRow(2).getCell(col('note')).value = {
      richText: [{ text: 'chuyển ' }, { text: 'khoản' }],
    };
    const rows = await readReviewWorkbook(
      Buffer.from(await wb.xlsx.writeBuffer()),
    );
    expect(rows).toEqual([
      {
        row: 2,
        caseId: 'c1',
        type: 'GENERAL',
        code: 'GR-PDV2610-0004',
        outcome: 'ĐÃ TRẢ NGOÀI',
        paidDate: '05/10/2026',
        note: 'chuyển khoản',
      },
    ]);
  });

  it('thiếu sheet hoặc cột thì báo lỗi', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet(REVIEW_SHEET).addRow(['case_id', 'loai']);
    await expect(
      readReviewWorkbook(Buffer.from(await wb.xlsx.writeBuffer())),
    ).rejects.toThrow('Sheet thiếu cột "Mã phiếu"');
    const empty = new ExcelJS.Workbook();
    empty.addWorksheet('Khác');
    await expect(
      readReviewWorkbook(Buffer.from(await empty.xlsx.writeBuffer())),
    ).rejects.toThrow('Không thấy sheet');
  });
});

import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import {
  dropWorkSheets,
  reconCase,
  reconEmptyWork,
  reconVoucher,
} from '../testing/reconciliation-garage.fixtures';
import {
  RECONCILIATION_GARAGE_META_SHEET,
  RECONCILIATION_GARAGE_SHEET,
  reconciliationGarageColumnLetter as col,
  type ReconciliationGarageColumnKey,
} from './reconciliation-garage-columns';
import { parseReconciliationGarageFile } from './reconciliation-garage-parse.helper';
import {
  readDraft,
  readReconciliationGarageRows,
} from './reconciliation-garage-rows.helper';
import { buildReconciliationGarageSnapshot } from './reconciliation-garage-snapshot.helper';
import { buildReconciliationGarageWorkbook } from './reconciliation-garage-workbook.helper';

type Setter = (
  key: ReconciliationGarageColumnKey | 'revenue',
  row: number,
  value: unknown,
) => void;

/**
 * Hàng 1–2 tổng, 3 nhãn vùng, 4 tiêu đề, 5 dòng ví dụ. c1: dòng PDV (6), phiếu PT-001 (7), dòng trống (8);
 * c2: dòng PDV (9), dòng trống (10). Vùng trống cuối file từ hàng 11.
 */
async function roundTrip(change: (set: Setter, ws: ExcelJS.Worksheet) => void) {
  const built = buildReconciliationGarageSnapshot({
    cases: [reconCase(), reconCase({ id: 'c2', code: 'GR-PDV-002' })],
    vouchers: [reconVoucher()],
  });
  const buffer = await buildReconciliationGarageWorkbook({
    batchId: 'batch-1',
    rows: built.sheet,
    work: reconEmptyWork(),
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  dropWorkSheets(wb);
  const ws = wb.getWorksheet(RECONCILIATION_GARAGE_SHEET)!;
  change((key, row, value) => {
    ws.getCell(`${col(key)}${row}`).value = value as ExcelJS.CellValue;
  }, ws);
  const parsed = await parseReconciliationGarageFile(
    Buffer.from(await wb.xlsx.writeBuffer()),
  );
  return {
    parsed,
    ...readReconciliationGarageRows({
      parsed: parsed.rows,
      snapshot: built.snapshot,
    }),
  };
}

const fillReceipt = (set: Setter, row: number) => {
  set('type', row, 'Thu');
  set('date', row, '05/12/2026');
  set('amount', row, 200);
  set('method', row, 'Chuyển khoản');
  set('content', row, '2. Tất toán');
};

describe('parse + đọc dòng file đối chiếu PDV', () => {
  it('không sửa gì: chỉ còn dòng phiếu có sẵn, ô điền khớp ảnh chụp', async () => {
    const { parsed, rows, errors } = await roundTrip(() => undefined);
    expect(parsed.batchId).toBe('batch-1');
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      key: 1,
      caseId: 'c1',
      voucherId: 'v1',
      draft: null,
      texts: { type: 'Thu', amount: 300, date: '2026-12-02', payer: 'KH' },
    });
  });

  it('dòng trống dưới PDV: đọc thành phiếu nháp, mặc định trạng thái theo loại', async () => {
    const { rows, errors } = await roundTrip((set) => {
      fillReceipt(set, 8);
      set('type', 10, 'Chi');
      set('date', 10, '2026-12-06');
      set('amount', 10, '1.500.000');
      set('method', 10, 'Tiền mặt');
      set('content', 10, '9. Phụ tùng / vật tư');
      set('partner', 10, 'NCC  B');
    });
    expect(errors).toEqual([]);
    const drafts = rows.filter((r) => r.draft);
    expect(drafts.map((r) => [r.key, r.caseId])).toEqual([
      [2, 'c1'],
      [3, 'c2'],
    ]);
    expect(drafts[0].draft).toMatchObject({
      voucherType: 'RECEIPT',
      transDate: '2026-12-05',
      amount: 200,
      status: 'PAID',
      payerType: null,
    });
    expect(drafts[1].draft).toMatchObject({
      voucherType: 'PAYMENT',
      amount: 1_500_000,
      status: 'PENDING',
      partnerName: 'NCC B',
    });
  });

  it('dòng thêm ở vùng trống cuối: tìm PDV theo mã; mã lạ thì lỗi', async () => {
    const { rows, errors } = await roundTrip((set) => {
      set('caseCode', 20, 'gr-pdv-002');
      fillReceipt(set, 20);
      set('caseCode', 21, 'GR-PDV-999');
      fillReceipt(set, 21);
      fillReceipt(set, 22);
    });
    expect(rows.find((r) => r.rowNumber === 20)).toMatchObject({
      key: null,
      caseId: 'c2',
    });
    expect(errors).toEqual([
      expect.objectContaining({
        rowNumber: 21,
        message: expect.stringContaining('GR-PDV-999'),
      }),
      {
        rowNumber: 22,
        message: 'Thiếu Mã PDV',
        hint: expect.stringContaining('Mã PDV'),
        sheet: 'RECON',
      },
    ]);
  });

  it('sửa ô khóa hoặc chép khóa dòng: loại cả dòng', async () => {
    const { rows, errors } = await roundTrip((set) => {
      set('caseCode', 7, 'GR-PDV-002');
      fillReceipt(set, 8);
      set('rowKey', 8, 3);
      fillReceipt(set, 10);
    });
    expect(rows).toEqual([]);
    expect(errors.map((e) => e.rowNumber)).toEqual([7, 8, 10]);
    expect(errors[0].message).toContain('Mã PDV');
    expect(errors[1].message).toContain('Khóa dòng');
    expect(errors[2].message).toContain('Khóa dòng');
  });

  it('dòng ví dụ (hàng 5) luôn bị bỏ qua, kể cả khi bị sửa', async () => {
    const { rows, errors } = await roundTrip((set) => {
      set('caseCode', 5, 'GR-PDV-002');
      set('amount', 5, 999);
    });
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.rowNumber)).toEqual([7]);
  });

  it('dòng PDV: không sửa thì bỏ qua; điền phiếu vào dòng PDV thì báo lỗi', async () => {
    const { rows, errors } = await roundTrip((set) => {
      set('revenue', 6, 123);
      fillReceipt(set, 9);
    });
    expect(rows.map((r) => r.rowNumber)).toEqual([7]);
    expect(errors).toEqual([
      {
        rowNumber: 9,
        message: expect.stringContaining('Dòng PDV'),
        hint: expect.stringContaining('dòng PDV chỉ để xem'),
        sheet: 'RECON',
      },
    ]);
  });

  it('file cũ (tiêu đề ở hàng 1, không có (*), không có dòng ví dụ) vẫn đọc đúng', async () => {
    const { rows, errors } = await roundTrip((set, ws) => {
      ws.unMergeCells('A3');
      ws.spliceRows(1, 3);
      ws.getRow(1).eachCell((cell) => {
        if (typeof cell.value === 'string') {
          cell.value = cell.value.replace(' (*)', '');
        }
      });
      ws.spliceRows(2, 1);
      fillReceipt(set, 4);
    });
    expect(errors).toEqual([]);
    expect(rows.map((r) => [r.rowNumber, r.key, r.caseId])).toEqual([
      [3, 1, 'c1'],
      [4, 2, 'c1'],
    ]);
  });

  it('file bố cục cũ (cột thông tin PDV lặp trên từng dòng phiếu) vẫn đọc đúng', async () => {
    const built = buildReconciliationGarageSnapshot({
      cases: [reconCase()],
      vouchers: [reconVoucher()],
    });
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(RECONCILIATION_GARAGE_SHEET);
    wb.addWorksheet(RECONCILIATION_GARAGE_META_SHEET).getCell('A1').value =
      'batch-1';
    // Thứ tự và tên cột của file đợt 2.
    ws.addRow([
      'Mã PDV (*)',
      'Biển số',
      'Khách hàng',
      'Ngày PDV',
      'Tổng tiền PDV',
      'Đã thu',
      'Còn phải thu',
      'Mã phiếu',
      'Loại (*)',
      'Ngày (*)',
      'Bên trả',
      'Đối tượng',
      'Số tiền (*)',
      'Phương thức (*)',
      'Mã dòng tiền',
      'Nội dung (*)',
      'Trạng thái',
      'Ghi chú',
      'Khóa dòng',
    ]);
    const info = ['GR-PDV-001', '30A-1', 'Anh A', '2026-12-01', 1000, 300, 700];
    ws.addRow([
      ...info,
      'PT-001',
      'Thu',
      '2026-12-02',
      'KH',
      'Anh A',
      300,
      'Tiền mặt',
      '',
      '1. KH thanh toán',
      'Đã thu',
      '',
      1,
    ]);
    ws.addRow([
      ...info,
      '',
      'Chi',
      '2026-12-06',
      '',
      '',
      50,
      'Tiền mặt',
      '',
      '9. Phụ tùng / vật tư',
      '',
      '',
      2,
    ]);
    const parsed = await parseReconciliationGarageFile(
      Buffer.from(await wb.xlsx.writeBuffer()),
    );
    const { rows, errors } = readReconciliationGarageRows({
      parsed: parsed.rows,
      snapshot: built.snapshot,
    });
    expect(errors).toEqual([]);
    expect(rows.map((r) => [r.key, r.voucherId, r.draft?.amount])).toEqual([
      [1, 'v1', undefined],
      [2, null, 50],
    ]);
  });

  it('file không phải của hệ thống: 400', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet(RECONCILIATION_GARAGE_SHEET);
    await expect(
      parseReconciliationGarageFile(Buffer.from(await wb.xlsx.writeBuffer())),
    ).rejects.toBeInstanceOf(BadRequestException);
    wb.addWorksheet(RECONCILIATION_GARAGE_META_SHEET).getCell('A1').value = 'b';
    await expect(
      parseReconciliationGarageFile(Buffer.from(await wb.xlsx.writeBuffer())),
    ).rejects.toThrow(/thiếu cột/);
  });
});

describe('readDraft', () => {
  const row = (cells: Record<string, string | number>) => ({
    rowNumber: 9,
    cells,
  });
  const base = {
    type: 'Thu',
    date: '2026-12-05',
    amount: 100,
    method: 'Tiền mặt',
    content: '1. KH thanh toán',
  };

  it('lỗi từng ô', () => {
    expect(readDraft(row({ ...base, type: 'X' }))).toContain('Loại');
    expect(readDraft(row({ ...base, amount: 0 }))).toContain('Số tiền');
    expect(readDraft(row({ ...base, date: 'abc' }))).toContain('Ngày');
    expect(readDraft(row({ ...base, method: 'Séc' }))).toContain('Phương thức');
    expect(
      readDraft(row({ ...base, content: '9. Phụ tùng / vật tư' })),
    ).toContain('không thuộc phiếu thu');
    expect(readDraft(row({ ...base, payer: 'NV' }))).toContain('Bên trả');
    expect(readDraft(row({ ...base, status: 'Đã hủy' }))).toContain(
      'Trạng thái',
    );
  });

  it('bên trả BH, trạng thái theo nhãn', () => {
    expect(
      readDraft(row({ ...base, payer: 'bh', status: 'Dự kiến' })),
    ).toMatchObject({ payerType: 'BH', status: 'EXPECTED' });
  });
});

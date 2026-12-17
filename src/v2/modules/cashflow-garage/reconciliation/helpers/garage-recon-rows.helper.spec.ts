import { BadRequestException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';

import { reconCase, reconVoucher } from '../testing/garage-recon.fixtures';
import {
  GARAGE_RECON_META_SHEET,
  GARAGE_RECON_SHEET,
  garageReconColumnLetter as col,
  type GarageReconColumnKey,
} from './garage-recon-columns';
import { parseGarageReconFile } from './garage-recon-parse.helper';
import { readDraft, readGarageReconRows } from './garage-recon-rows.helper';
import { buildGarageReconSnapshot } from './garage-recon-snapshot.helper';
import { buildGarageReconWorkbook } from './garage-recon-workbook.helper';

type Setter = (key: GarageReconColumnKey, row: number, value: unknown) => void;

/** Hàng 2 là dòng ví dụ. File gồm c1 (phiếu PT-001 + 2 dòng trống: dòng 3..5) và c2 (2 dòng trống: dòng 6..7). */
async function roundTrip(change: (set: Setter, ws: ExcelJS.Worksheet) => void) {
  const built = buildGarageReconSnapshot({
    cases: [reconCase(), reconCase({ id: 'c2', code: 'GR-PDV-002' })],
    vouchers: [reconVoucher()],
  });
  const buffer = await buildGarageReconWorkbook({
    batchId: 'batch-1',
    rows: built.sheet,
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.getWorksheet(GARAGE_RECON_SHEET)!;
  change((key, row, value) => {
    ws.getCell(`${col(key)}${row}`).value = value as ExcelJS.CellValue;
  }, ws);
  const parsed = await parseGarageReconFile(
    Buffer.from(await wb.xlsx.writeBuffer()),
  );
  return {
    parsed,
    ...readGarageReconRows({ parsed: parsed.rows, snapshot: built.snapshot }),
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
      fillReceipt(set, 4);
      set('type', 6, 'Chi');
      set('date', 6, '2026-12-06');
      set('amount', 6, '1.500.000');
      set('method', 6, 'Tiền mặt');
      set('content', 6, '9. Phụ tùng / vật tư');
      set('partner', 6, 'NCC  B');
    });
    expect(errors).toEqual([]);
    const drafts = rows.filter((r) => r.draft);
    expect(drafts.map((r) => [r.key, r.caseId])).toEqual([
      [2, 'c1'],
      [4, 'c2'],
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
      { rowNumber: 21, message: expect.stringContaining('GR-PDV-999') },
      { rowNumber: 22, message: 'Thiếu Mã PDV' },
    ]);
  });

  it('sửa ô khóa hoặc chép khóa dòng: loại cả dòng', async () => {
    const { rows, errors } = await roundTrip((set) => {
      set('caseTotal', 3, 999);
      fillReceipt(set, 4);
      set('rowKey', 4, 3);
      fillReceipt(set, 5);
    });
    expect(rows).toEqual([]);
    expect(errors.map((e) => e.rowNumber)).toEqual([3, 4, 5]);
    expect(errors[0].message).toContain('Tổng tiền PDV');
    expect(errors[1].message).toContain('Khóa dòng');
    expect(errors[2].message).toContain('Khóa dòng');
  });

  it('dòng ví dụ (hàng 2) luôn bị bỏ qua, kể cả khi bị sửa', async () => {
    const { rows, errors } = await roundTrip((set) => {
      set('caseCode', 2, 'GR-PDV-002');
      set('amount', 2, 999);
    });
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.rowNumber)).toEqual([3]);
  });

  it('file cũ (không có (*), không có dòng ví dụ) vẫn đọc đúng', async () => {
    const { rows, errors } = await roundTrip((set, ws) => {
      ws.getRow(1).eachCell((cell) => {
        cell.value = (cell.value as string).replace(' (*)', '');
      });
      ws.spliceRows(2, 1);
      fillReceipt(set, 3);
    });
    expect(errors).toEqual([]);
    expect(rows.map((r) => [r.rowNumber, r.key, r.caseId])).toEqual([
      [2, 1, 'c1'],
      [3, 2, 'c1'],
    ]);
  });

  it('file không phải của hệ thống: 400', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet(GARAGE_RECON_SHEET);
    await expect(
      parseGarageReconFile(Buffer.from(await wb.xlsx.writeBuffer())),
    ).rejects.toBeInstanceOf(BadRequestException);
    wb.addWorksheet(GARAGE_RECON_META_SHEET).getCell('A1').value = 'b';
    await expect(
      parseGarageReconFile(Buffer.from(await wb.xlsx.writeBuffer())),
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

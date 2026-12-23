import * as ExcelJS from 'exceljs';

import { parseReconciliationFile } from './reconciliation-finance-parse.helper';
import { readReconciliationRows } from './reconciliation-finance-rows.helper';
import { buildReconSnapshot } from './reconciliation-finance-snapshot.helper';
import { buildReconciliationWorkbook } from './reconciliation-finance-workbook.helper';
import {
  RECON_META_SHEET,
  RECON_SHEET,
  reconColumnLetter as col,
  type ReconColumnKey,
} from './reconciliation-finance-columns';

const source = (id: string, code: string, moneyIn: number, moneyOut = 0) => ({
  id,
  code,
  date: '2026-01-05',
  description: `CK ${code}`,
  counterparty: 'Công ty A',
  money_in: moneyIn,
  money_out: moneyOut,
  partner_id: 'p1',
  classification: 'OPERATING',
  purpose: 'CUSTOMER_PAYMENT',
  branch_ids: ['b1'],
  note: null,
});

async function exportFile() {
  const built = buildReconSnapshot({
    sources: [source('v1', 'BNK-1', 1000), source('v2', 'BNK-2', 0, 500)],
    pairs: [
      {
        source_id: 'v1',
        target_id: 'i1',
        amount: 400,
        ids: ['a1'],
        note: null,
      },
    ],
    invoices: [
      {
        id: 'i1',
        cash_direction: 'IN',
        code: 'C26T-1',
        partner_name: 'Công ty A',
        remaining: 600,
      },
      {
        id: 'i2',
        cash_direction: 'OUT',
        code: 'C26T-2',
        partner_name: 'Công ty B',
        remaining: 500,
      },
    ],
    partners: [{ id: 'p1', label: '0100 · Công ty A' }],
    branches: [{ id: 'b1', label: 'Trụ sở' }],
  });
  const buffer = await buildReconciliationWorkbook({
    batchId: 'batch-1',
    rows: built.sheet,
    ...built.lists,
  });
  return { ...built, buffer };
}

async function edit(
  buffer: Buffer,
  change: (
    set: (key: ReconColumnKey, row: number, value: unknown) => void,
  ) => void,
) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.getWorksheet(RECON_SHEET)!;
  change((key, row, value) => {
    ws.getCell(`${col(key)}${row}`).value = value as ExcelJS.CellValue;
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('file đối chiếu (ghi rồi đọc lại)', () => {
  it('giữ mã lô, dropdown theo dòng và sheet ẩn', async () => {
    const { buffer } = await exportFile();
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const ws = wb.getWorksheet(RECON_SHEET)!;
    expect(wb.getWorksheet(RECON_META_SHEET)!.getCell('A1').value).toBe(
      'batch-1',
    );
    const formula = (key: ReconColumnKey, row: number) =>
      ws.getCell(`${col(key)}${row}`).dataValidation?.formulae?.[0] as string;
    expect(formula('invoice', 3)).toBe('IF(N($F3)>0,hd_chi,hd_thu)');
    expect(formula('purpose', 2)).toContain('INDIRECT("muc_dich_"');
    expect(formula('partner', 400)).toBe('doi_tac');
    expect(ws.getColumn(col('rowKey')).hidden).toBe(true);
  });

  it('file không sửa thì đọc ra đúng ảnh chụp, không lỗi', async () => {
    const { buffer, snapshot } = await exportFile();
    const parsed = await parseReconciliationFile(buffer);
    const read = readReconciliationRows({
      parsed: parsed.rows,
      snapshot,
      typedInvoices: new Map(),
    });
    expect(parsed.batchId).toBe('batch-1');
    expect(read.errors).toEqual([]);
    expect(read.rows.map((r) => [r.entityId, r.linkId, r.amount])).toEqual([
      ['v1', 'i1', 400],
      ['v2', null, null],
    ]);
    expect(read.rows[0].fields).toEqual(snapshot.rows[0].fields);
  });

  it('nhận ô đã sửa; chặn cột khóa và hóa đơn sai chiều', async () => {
    const { buffer, snapshot, lists } = await exportFile();
    const parsed = await parseReconciliationFile(
      await edit(buffer, (set) => {
        set('amount', 2, 700);
        set('classification', 2, 'Khác');
        set('purpose', 2, 'Khác');
        set('invoice', 3, lists.invoices.IN[0]);
        set('amount', 3, 100);
        set('code', 4, 'BNK-1');
        set('moneyIn', 4, 999);
      }),
    );
    const read = readReconciliationRows({
      parsed: parsed.rows,
      snapshot,
      typedInvoices: new Map(),
    });
    expect(read.rows).toHaveLength(1);
    expect(read.rows[0].amount).toBe(700);
    // Nhóm suy ra từ mục đích: "Khác" thuộc hoạt động kinh doanh (B03 06/07).
    expect(read.rows[0].fields).toMatchObject({
      classification: 'OPERATING',
      purpose: 'OTHER',
    });
    expect(read.errors.map((e) => e.rowNumber)).toEqual([3, 4]);
  });

  it('file lạ bị từ chối', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('Sheet1');
    await expect(
      parseReconciliationFile(Buffer.from(await wb.xlsx.writeBuffer())),
    ).rejects.toThrow('không phải file đối chiếu');
  });
});

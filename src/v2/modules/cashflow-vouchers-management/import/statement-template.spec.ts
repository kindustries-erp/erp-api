import * as ExcelJS from 'exceljs';

import { buildStatementTemplate } from './statement-template.builder';
import { parseStatementTemplate } from './statement-template.parser';

const NOW = new Date('2026-12-18T03:00:00Z');

async function load(buffer: Buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  return wb;
}

/** Điền file mẫu như người dùng rồi đọc lại. */
async function fill(rows: unknown[][]) {
  const wb = await load(await buildStatementTemplate('VCB 0071'));
  rows.forEach((values, i) => {
    values.forEach((v, c) => {
      if (v !== '') wb.worksheets[0].getCell(i + 2, c + 1).value = v as string;
    });
  });
  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return parseStatementTemplate({ originalname: 'mau.xlsx', buffer }, NOW);
}

describe('file mẫu import', () => {
  it('tiêu đề in đậm, có ghi chú, cố định dòng đầu; ví dụ và hướng dẫn ở sheet riêng', async () => {
    const wb = await load(await buildStatementTemplate('VCB 0071'));
    expect(wb.worksheets.map((s) => s.name)).toEqual([
      'Sao kê',
      'Ví dụ',
      'Hướng dẫn',
    ]);
    const [main, example, guide] = wb.worksheets;
    expect(main.views[0]).toMatchObject({ state: 'frozen', ySplit: 1 });
    for (let c = 1; c <= 10; c++) {
      const cell = main.getCell(1, c);
      expect(cell.font?.bold).toBe(true);
      expect(cell.note).toBeTruthy();
    }
    expect(main.getCell(1, 1).text).toContain('(*)');
    expect(main.getColumn(5).numFmt).toBe('@');
    expect(main.getCell(2, 1).value).toBeNull();
    expect(example.rowCount).toBe(4);
    expect(guide.getCell(2, 2).text).toBe('VCB 0071');
  });

  it('file mẫu chưa điền: báo không có dữ liệu, không lấy dòng ví dụ', async () => {
    const out = await fill([]);
    expect(out?.rows).toEqual([]);
    expect(out?.issues).toEqual([
      expect.objectContaining({ severity: 'error' }),
    ]);
  });

  it('điền rồi đọc lại đúng: giờ VN, số 0 đầu tài khoản, số kiểu VN', async () => {
    const out = await fill([
      [
        '01/12/2026 09:15:30',
        5000000,
        '',
        '15.000.000',
        '000123',
        'Thu tiền',
        'CTY A',
        '0071000123456',
        'VCB',
        '01/12/2026',
      ],
      ['02/12/2026', '', '11.000', '', '', 'Phí'],
    ]);
    expect(out?.issues).toEqual([]);
    expect(out?.rows).toEqual([
      expect.objectContaining({
        rowNumber: 2,
        transactedAt: new Date('2026-12-01T02:15:30Z'),
        creditAmount: 5000000,
        debitAmount: 0,
        balance: 15000000,
        referenceNumber: '000123',
        correspondentAccount: '0071000123456',
        efdDate: new Date('2026-11-30T17:00:00Z'),
      }),
      expect.objectContaining({
        rowNumber: 3,
        transactedAt: new Date('2026-12-01T17:00:00Z'),
        creditAmount: 0,
        debitAmount: 11000,
        balance: null,
        referenceNumber: null,
      }),
    ]);
  });

  it('dòng sai báo đúng dòng và cột', async () => {
    const out = await fill([
      ['01/12/2026', 5, '', '', '', 'đúng'],
      ['32/12/2026', 5, '', '', '', 'sai ngày'],
      ['01/12/2026', 5, 6, '', '', 'cả hai cột tiền'],
      ['01/12/2026', '', '', '', '', 'không có tiền'],
      ['01/12/2026', -5, '', '', '', 'số âm'],
      ['01/12/2026', 5, '', '', '', ''],
      ['12/01/2027', 5, '', '', '', 'tương lai'],
    ]);
    expect(out?.rows.map((r) => r.rowNumber)).toEqual([2]);
    expect(out?.issues.map((i) => [i.row, i.column, i.severity])).toEqual([
      [3, 'Ngày giao dịch', 'error'],
      [4, 'Tiền vào', 'error'],
      [5, 'Tiền vào', 'error'],
      [6, 'Tiền vào', 'error'],
      [7, 'Diễn giải', 'error'],
      [8, 'Ngày giao dịch', 'error'],
    ]);
    expect(out?.issues[0].message).not.toMatch(/^Dòng/);
  });

  it('file của ngân hàng hoặc file hỏng thì trả null để dùng parser khác', async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('S').addRow([
      'STT',
      'Ngày GD',
      'Phát sinh Nợ',
      'Phát sinh Có',
    ]);
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    await expect(
      parseStatementTemplate({ originalname: 'bidv.xlsx', buffer }),
    ).resolves.toBeNull();
    await expect(
      parseStatementTemplate({
        originalname: 'x.xlsx',
        buffer: Buffer.from('hỏng'),
      }),
    ).resolves.toBeNull();
  });
});

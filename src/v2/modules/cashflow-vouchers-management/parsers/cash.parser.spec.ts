import * as ExcelJS from 'exceljs';
import { parseCashXlsx } from './cash.parser';

const CASH_BOOK_ID = '11111111-1111-4111-8111-111111111111';
const BRANCH_ID = '22222222-2222-4222-8222-222222222222';

async function buildCashFile(
  headers: string[],
  rows: Array<Array<string | number>>,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Cash');
  sheet.addRow(headers);
  for (const row of rows) sheet.addRow(row);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe('parseCashXlsx — chiều Thu/Chi của sổ quỹ', () => {
  it('cột "Thu" ghi vào creditAmount (thu = credit), cột "Chi" vào debitAmount', async () => {
    const buffer = await buildCashFile(
      ['STT', 'Ngày GD', 'Thu', 'Chi', 'Diễn giải'],
      [
        [1, '2026-10-27 00:00:00', 500000, 0, 'Khách trả tiền'],
        [2, '2026-10-28 00:00:00', 0, 200000, 'Chi phí vận chuyển'],
      ],
    );

    const [receipt, payment] = await parseCashXlsx(
      buffer,
      BRANCH_ID,
      undefined,
      CASH_BOOK_ID,
    );

    expect(receipt).toMatchObject({
      sourceType: 'CASH',
      creditAmount: 500000,
      debitAmount: 0,
    });
    expect(payment).toMatchObject({
      sourceType: 'CASH',
      creditAmount: 0,
      debitAmount: 200000,
    });
  });

  it('header "Phát sinh Nợ" (thu tiền) ghi vào creditAmount, "Phát sinh Có" (chi) vào debitAmount', async () => {
    const buffer = await buildCashFile(
      ['STT', 'Ngày GD', 'Phát sinh Nợ', 'Phát sinh Có'],
      [
        [1, '2026-10-27 00:00:00', 108000, 0],
        [2, '2026-10-28 00:00:00', 0, 54000],
      ],
    );

    const [receipt, payment] = await parseCashXlsx(
      buffer,
      BRANCH_ID,
      undefined,
      CASH_BOOK_ID,
    );

    expect(receipt).toMatchObject({ creditAmount: 108000, debitAmount: 0 });
    expect(payment).toMatchObject({ creditAmount: 0, debitAmount: 54000 });
  });

  it('cột "Số tham chiếu" không bị nhận nhầm là cột Chi', async () => {
    const buffer = await buildCashFile(
      ['STT', 'Ngày GD', 'Thu', 'Chi', 'Số tham chiếu'],
      [[1, '2026-10-28 00:00:00', 0, 200000, 'PC01']],
    );
    const [row] = await parseCashXlsx(
      buffer,
      BRANCH_ID,
      undefined,
      CASH_BOOK_ID,
    );
    expect(row).toMatchObject({ debitAmount: 200000, referenceNumber: 'PC01' });
  });

  it('dòng có tiền nhưng không đọc được ngày, số tiền hoặc thiếu STT thì cảnh báo; dòng tổng cộng và "-" thì không', async () => {
    const buffer = await buildCashFile(
      ['STT', 'Ngày GD', 'Thu', 'Chi'],
      [
        [1, 'sai ngày', 1000, 0],
        [2, '2026-10-28 00:00:00', '1.000.000đ', 0],
        ['', '2026-10-28 00:00:00', 500, 0],
        [4, '2026-10-28 00:00:00', 700, '-'],
        ['', '', 5000, 0],
      ],
    );
    const issues: { row: number; message: string }[] = [];
    const rows = await parseCashXlsx(
      buffer,
      BRANCH_ID,
      undefined,
      CASH_BOOK_ID,
      (i) => issues.push(i),
    );
    expect(rows.map((r) => [r.rowNumber, r.creditAmount])).toEqual([[5, 700]]);
    expect(issues.map((i) => [i.row, i.message])).toEqual([
      [2, 'Ngày giao dịch không đọc được'],
      [3, 'Số tiền không đọc được'],
      [4, 'Thiếu STT'],
    ]);
  });
});

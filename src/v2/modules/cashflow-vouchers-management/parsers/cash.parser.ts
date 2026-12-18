import * as ExcelJS from 'exceljs';
import type { ParsedBankTransaction } from './parsed-bank-transaction.type';
import type { ReportIssue } from '../import/statement.types';
import { parseVNLocalDate } from './date-parser';

export async function parseCashXlsx(
  buffer: Buffer | any,
  branchId: string | undefined,
  bankAccountId?: string,
  cashBookId?: string,
  report?: ReportIssue,
): Promise<ParsedBankTransaction[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const worksheet = workbook.worksheets[0];
  if (!worksheet) {
    throw new Error('File excel không có dữ liệu');
  }

  const transactions: ParsedBankTransaction[] = [];
  let startParsing = false;

  // Find column mapping dynamically based on header
  let colMap: Record<string, number> = {};

  worksheet.eachRow((row, rowNumber) => {
    if (!startParsing) {
      const rowValues = row.values as any[];
      // Check if this is the header row by looking for key columns
      const hasStt = rowValues.some((v) =>
        String(v).toLowerCase().includes('stt'),
      );
      const hasDate = rowValues.some(
        (v) =>
          String(v).toLowerCase().includes('ngày gd') ||
          String(v).toLowerCase().includes('ngày giao dịch'),
      );

      if (hasStt && hasDate) {
        startParsing = true;
        // Build column map
        rowValues.forEach((val, idx) => {
          if (!val) return;
          const header = String(val).toLowerCase().trim();
          if (header.includes('stt')) colMap['stt'] = idx;
          // Trước cột Chi: "tham chiếu" cũng chứa "chi".
          else if (header.includes('số tham chiếu')) colMap['refNum'] = idx;
          else if (
            header.includes('ngày gd') ||
            header.includes('ngày giao dịch')
          )
            colMap['transDate'] = idx;
          else if (header.includes('ngày hl') || header.includes('hiệu lực'))
            colMap['efdDate'] = idx;
          else if (
            header.includes('phát sinh nợ') ||
            header.includes('thu') ||
            header.includes('ghi nợ')
          )
            colMap['receipt'] = idx;
          else if (
            header.includes('phát sinh có') ||
            header.includes('chi') ||
            header.includes('ghi có')
          )
            colMap['payment'] = idx;
          else if (header.includes('số dư')) colMap['balance'] = idx;
          else if (
            header.includes('số ct') ||
            header.includes('chứng từ') ||
            header.includes('mã gd')
          )
            colMap['seqNo'] = idx;
          else if (header.includes('diễn giải')) colMap['description'] = idx;
          else if (header.includes('tk đối ứng')) colMap['corrAccount'] = idx;
          else if (
            header.includes('tên đối ứng') ||
            header.includes('người nộp') ||
            header.includes('người nhận')
          )
            colMap['corrName'] = idx;
          else if (
            header.includes('nh đối ứng') ||
            header.includes('ngân hàng đối ứng')
          )
            colMap['corrBank'] = idx;
        });
      }
      return;
    }

    // Parse data row
    const getVal = (colKey: string) => {
      const idx = colMap[colKey];
      if (!idx) return null;
      const cell = row.getCell(idx);
      return cell ? cell.value : null;
    };

    const parseString = (colKey: string) => {
      const val = getVal(colKey);
      if (val === null || val === undefined) return null;
      if (typeof val === 'object' && 'richText' in val) {
        return (val as any).richText
          .map((t: any) => t.text)
          .join('')
          .trim();
      }
      return String((val as any)?.toString?.() || '').trim();
    };

    const parseNumber = (colKey: string) => {
      const val = getVal(colKey);
      if (typeof val === 'number') return val;
      if (typeof val === 'string') {
        const num = Number(val.replace(/,/g, '').replace(/ /g, ''));
        return isNaN(num) ? 0 : num;
      }
      return 0;
    };

    const parseDate = (colKey: string): Date | null => {
      const val = getVal(colKey);
      return parseVNLocalDate(val);
    };

    const stt = parseNumber('stt');
    const transDate = parseDate('transDate');
    const amountKeys = ['receipt', 'payment'];
    const badAmount = amountKeys.some((key) => {
      const val = getVal(key);
      // Dấu "-" là cách file ghi ô không có tiền.
      return (
        typeof val === 'string' &&
        !['', '-'].includes(val.trim()) &&
        isNaN(Number(val.replace(/[, ]/g, '')))
      );
    });
    if (!stt || !transDate || badAmount) {
      // Dòng trống và dòng tổng cộng không có cả ngày lẫn STT: bỏ qua bình thường.
      const hasAmount = amountKeys.some((key) => parseNumber(key) > 0);
      if ((stt || transDate) && (hasAmount || badAmount)) {
        let message = 'Ngày giao dịch không đọc được';
        if (badAmount) message = 'Số tiền không đọc được';
        else if (transDate) message = 'Thiếu STT';
        report?.({ row: rowNumber, message, severity: 'warning' });
      }
      return;
    }

    transactions.push({
      rowNumber,
      sourceType: bankAccountId ? 'BANK' : 'CASH',
      branchId,
      bankAccountId,
      cashBookId,
      stt,
      transDate: transDate.toISOString(),
      efdDate: parseDate('efdDate')?.toISOString(),
      referenceNumber: parseString('refNum') || undefined,
      // Sổ quỹ: thu = credit_amount, chi = debit_amount (đồng bộ backend và web)
      creditAmount: parseNumber('receipt'),
      debitAmount: parseNumber('payment'),
      balance: parseNumber('balance') || undefined,
      seqNo: parseString('seqNo') || undefined,
      description: parseString('description') || undefined,
      correspondentAccount: parseString('corrAccount') || undefined,
      correspondentName: parseString('corrName') || undefined,
      correspondentBank: parseString('corrBank') || undefined,
    });
  });

  return transactions;
}

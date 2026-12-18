import type * as ExcelJS from 'exceljs';

import {
  normalizeCellValue,
  normalizeHeaderText,
  parseImportRows,
  readImportWorkbook,
} from '@/v2/core/engines/xlsx';

import type { ParsedStatementRow, StatementIssue } from './statement.types';
import {
  CREDIT_HEADER,
  DEBIT_HEADER,
  STATEMENT_TEMPLATE_SCHEMA,
} from './statement-template.schema';

const HEADER_SCAN_ROWS = 20;
const DAY_MS = 24 * 3600 * 1000;

/** File có cặp cột "Tiền vào" và "Tiền ra" là file mẫu chuẩn; file gốc TCB, BIDV, sổ quỹ không dùng cặp tên này. */
export function isStatementTemplate(sheet: ExcelJS.Worksheet): boolean {
  const wanted = [CREDIT_HEADER, DEBIT_HEADER].map(normalizeHeaderText);
  for (let r = 1; r <= Math.min(HEADER_SCAN_ROWS, sheet.rowCount); r++) {
    const texts = new Set<string>();
    sheet.getRow(r).eachCell((cell) => {
      const value = normalizeCellValue(cell.value);
      if (typeof value === 'string') texts.add(normalizeHeaderText(value));
    });
    if (wanted.every((w) => texts.has(w))) return true;
  }
  return false;
}

/** Đọc file mẫu. Trả `null` khi file không phải file mẫu, để dùng parser của ngân hàng. */
export async function parseStatementTemplate(
  file: { originalname: string; buffer: Buffer },
  now = new Date(),
): Promise<{ rows: ParsedStatementRow[]; issues: StatementIssue[] } | null> {
  // File hỏng hoặc lạ: để parser ngân hàng báo lỗi của nó.
  const sheet = await readImportWorkbook(file).catch(() => null);
  if (!sheet || !isStatementTemplate(sheet)) return null;

  const parsed = parseImportRows(sheet, STATEMENT_TEMPLATE_SCHEMA);
  const issues: StatementIssue[] = parsed.errors.map((e) => ({
    row: e.row,
    column: e.column,
    // Dòng và cột đã có trường riêng.
    message: e.message.replace(/^Dòng \d+, cột "[^"]*": /, ''),
    severity: 'error',
  }));
  const rows: ParsedStatementRow[] = [];
  for (const { rowNumber, data } of parsed.rows) {
    const creditAmount = data.creditAmount ?? 0;
    const debitAmount = data.debitAmount ?? 0;
    if (creditAmount > 0 === debitAmount > 0) {
      issues.push({
        row: rowNumber,
        column: CREDIT_HEADER,
        message: `Điền đúng một trong hai cột "${CREDIT_HEADER}" hoặc "${DEBIT_HEADER}"`,
        severity: 'error',
      });
      continue;
    }
    if (data.transactedAt.getTime() > now.getTime() + DAY_MS) {
      issues.push({
        row: rowNumber,
        column: 'Ngày giao dịch',
        message: 'Ngày giao dịch ở tương lai, kiểm tra lại thứ tự ngày/tháng',
        severity: 'error',
      });
      continue;
    }
    rows.push({
      rowNumber,
      transactedAt: data.transactedAt,
      efdDate: data.efdDate ?? null,
      referenceNumber: data.referenceNumber ?? null,
      debitAmount,
      creditAmount,
      balance: data.balance ?? null,
      seqNo: null,
      stt: null,
      description: data.description,
      correspondentName: data.correspondentName ?? null,
      correspondentAccount: data.correspondentAccount ?? null,
      correspondentBank: data.correspondentBank ?? null,
    });
  }
  issues.sort((a, b) => a.row - b.row);
  return { rows, issues };
}

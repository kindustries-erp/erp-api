import { BadRequestException } from '@nestjs/common';

import { parseStatementTemplate } from '../import/statement-template.parser';
import type {
  ParsedStatementFile,
  ParsedStatementRow,
  StatementFormat,
  StatementIssue,
} from '../import/statement.types';
import { parseBidvXlsx } from '../parsers/bidv.parser';
import { parseCashXlsx } from '../parsers/cash.parser';
import { parseTcbCsv, parseTcbXlsx } from '../parsers/tcb.parser';

export interface StatementFile {
  originalname: string;
  buffer: Buffer;
}

export interface StatementParseContext {
  bankAccountId?: string;
  cashBookId?: string;
  /** Mã ngân hàng của tài khoản (TCB, BIDV...), viết hoa. */
  bankCode?: string;
  /** Số tài khoản để parser đối chiếu với file. */
  expectedAccountNumber?: string;
}

type RawRow = Awaited<ReturnType<typeof parseBidvXlsx>>[number];

const num = (v: unknown): number => (v == null || v === '' ? 0 : Number(v));
const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

function toRow(d: RawRow): ParsedStatementRow {
  return {
    rowNumber: d.rowNumber,
    transactedAt: new Date(d.transDate),
    efdDate: d.efdDate ? new Date(d.efdDate) : null,
    referenceNumber: text(d.referenceNumber),
    debitAmount: num(d.debitAmount),
    creditAmount: num(d.creditAmount),
    balance: d.balance == null ? null : Number(d.balance),
    seqNo: text(d.seqNo),
    stt: d.stt == null ? null : Number(d.stt),
    description: d.description?.trim() ?? null,
    correspondentName: text(d.correspondentName),
    correspondentAccount: text(d.correspondentAccount),
    correspondentBank: text(d.correspondentBank),
  };
}

const isTcb = (file: StatementFile, bankCode?: string) =>
  bankCode === 'TCB' ||
  (!bankCode && file.originalname.toLowerCase().includes('tcb'));

async function parseOne(
  file: StatementFile,
  ctx: StatementParseContext,
): Promise<ParsedStatementFile> {
  const { bankAccountId, cashBookId, bankCode, expectedAccountNumber } = ctx;
  const ext = file.originalname.split('.').pop()?.toLowerCase();
  const issues: StatementIssue[] = [];
  const report = (issue: StatementIssue) => void issues.push(issue);
  const done = (
    format: StatementFormat,
    raw: RawRow[],
  ): ParsedStatementFile => ({
    fileName: file.originalname,
    format,
    rows: raw.map(toRow),
    issues,
  });
  const args = [
    file.buffer,
    undefined,
    bankAccountId,
    undefined,
    expectedAccountNumber,
    report,
  ] as const;

  if (ext === 'csv') {
    if (cashBookId || (bankCode && bankCode !== 'TCB')) {
      throw new BadRequestException(
        'File CSV chỉ hỗ trợ sao kê TCB. Vui lòng dùng file Excel hoặc file mẫu.',
      );
    }
    return done('TCB', parseTcbCsv(...args));
  }
  if (ext !== 'xlsx') {
    throw new BadRequestException(
      `Định dạng file không hỗ trợ: ${file.originalname}. Chỉ nhận .csv hoặc .xlsx`,
    );
  }
  const template = await parseStatementTemplate(file);
  if (template) {
    return { fileName: file.originalname, format: 'TEMPLATE', ...template };
  }
  if (cashBookId) {
    return done(
      'CASH',
      await parseCashXlsx(
        file.buffer,
        undefined,
        undefined,
        cashBookId,
        report,
      ),
    );
  }
  if (isTcb(file, bankCode)) return done('TCB', await parseTcbXlsx(...args));
  try {
    return done('BIDV', await parseBidvXlsx(...args));
  } catch (error) {
    if (!bankCode || bankCode === 'BIDV') throw error;
    throw new BadRequestException(
      `${file.originalname}: chưa đọc được file gốc của ngân hàng ${bankCode}, vui lòng dùng file mẫu`,
    );
  }
}

/**
 * Đọc từng file sao kê. File mẫu chuẩn được nhận ra theo tiêu đề cột cho mọi tài khoản; còn lại chọn parser như V1
 * (CSV chỉ TCB; xlsx sổ quỹ -> Cash; TCB theo mã ngân hàng hoặc tên file; còn lại BIDV).
 */
export async function parseStatementFiles(
  files: StatementFile[],
  ctx: StatementParseContext,
): Promise<ParsedStatementFile[]> {
  const out: ParsedStatementFile[] = [];
  for (const file of files) {
    try {
      out.push(await parseOne(file, ctx));
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(
        `${file.originalname}: ${(error as Error).message}`,
      );
    }
  }
  return out;
}

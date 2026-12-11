import { BadRequestException } from '@nestjs/common';

import { parseBidvXlsx } from '@/bank-transactions-core/parsers/bidv.parser';
import { parseCashXlsx } from '@/bank-transactions-core/parsers/cash.parser';
import {
  parseTcbCsv,
  parseTcbXlsx,
} from '@/bank-transactions-core/parsers/tcb.parser';

/** Một dòng sao kê đã đọc từ file, độc lập với DTO V1. */
export interface ParsedStatementRow {
  transactedAt: Date;
  efdDate: Date | null;
  referenceNumber: string | null;
  debitAmount: number;
  creditAmount: number;
  balance: number | null;
  seqNo: string | null;
  stt: number | null;
  description: string | null;
  correspondentName: string | null;
  correspondentAccount: string | null;
  correspondentBank: string | null;
}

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

type V1Row = Awaited<ReturnType<typeof parseBidvXlsx>>[number];

const num = (v: unknown): number => (v == null || v === '' ? 0 : Number(v));
const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

function toRow(d: V1Row): ParsedStatementRow {
  return {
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

/**
 * Ranh giới V1: đọc file sao kê bằng parser BIDV/TCB/Cash của `bank-transactions-core`, cùng quy tắc chọn
 * parser với import V1 (CSV chỉ TCB; xlsx sổ quỹ -> Cash; TCB theo mã ngân hàng hoặc tên file; còn lại BIDV).
 */
export async function parseStatementFiles(
  files: StatementFile[],
  ctx: StatementParseContext,
): Promise<ParsedStatementRow[]> {
  const { bankAccountId, cashBookId, bankCode, expectedAccountNumber } = ctx;
  const rows: ParsedStatementRow[] = [];
  for (const file of files) {
    const ext = file.originalname.split('.').pop()?.toLowerCase();
    let parsed: V1Row[];
    try {
      if (ext === 'csv') {
        if (cashBookId || (bankCode && bankCode !== 'TCB')) {
          throw new BadRequestException(
            'File CSV chỉ hỗ trợ sao kê TCB. Vui lòng dùng file Excel.',
          );
        }
        parsed = parseTcbCsv(
          file.buffer,
          undefined,
          bankAccountId,
          undefined,
          expectedAccountNumber,
        );
      } else if (ext === 'xlsx') {
        if (cashBookId) {
          parsed = await parseCashXlsx(
            file.buffer,
            undefined,
            undefined,
            cashBookId,
          );
        } else if (
          bankCode === 'TCB' ||
          (!bankCode && file.originalname.toLowerCase().includes('tcb'))
        ) {
          parsed = await parseTcbXlsx(
            file.buffer,
            undefined,
            bankAccountId,
            undefined,
            expectedAccountNumber,
          );
        } else {
          parsed = await parseBidvXlsx(
            file.buffer,
            undefined,
            bankAccountId,
            undefined,
            expectedAccountNumber,
          );
        }
      } else {
        throw new BadRequestException(
          `Định dạng file không hỗ trợ: ${file.originalname}. Chỉ nhận .csv hoặc .xlsx`,
        );
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException(
        `${file.originalname}: ${(error as Error).message}`,
      );
    }
    rows.push(...parsed.map(toRow));
  }
  return rows;
}

import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import type {
  StatementFormat,
  StatementIssue,
} from '../import/statement.types';
import type { BalanceBreak } from '../import/statement-balance-check';
import type { StatementGapReport } from '../import/statement-gaps';
import type {
  PlannedStatus,
  StatementChange,
} from '../import/statement-import.planner';

/** Số khóa bỏ qua tối đa: 5 file, mỗi file 5.000 dòng. */
const MAX_SKIP_KEYS = 25_000;

/** Dung lượng tối đa của trường `skipKeys` (khóa không có số tham chiếu gồm cả diễn giải). */
export const MAX_SKIP_KEYS_BYTES = 16 * 1024 * 1024;

export class CashflowImportTargetDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  bankAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cashBookId?: string;
}

/** Trường form kèm file khi xem trước hoặc import (multipart). */
export class PreviewCashflowStatementDto extends CashflowImportTargetDto {
  @ApiPropertyOptional({
    description:
      'Chi nhánh gán cho dòng mới; bỏ trống thì lấy chi nhánh đang chọn',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ImportCashflowStatementDto extends PreviewCashflowStatementDto {
  @ApiPropertyOptional({
    description:
      'Chuỗi JSON: mảng `key` (từ kết quả xem trước) của các dòng không ghi',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value) as unknown;
    } catch {
      return value;
    }
  })
  @IsArray()
  @ArrayMaxSize(MAX_SKIP_KEYS)
  @IsString({ each: true })
  @MaxLength(512, { each: true })
  skipKeys?: string[];
}

export class QueryCashflowImportBatchesDto extends CashflowImportTargetDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export interface CashflowImportPreviewRow {
  key: string;
  fileIndex: number;
  rowNumber: number;
  status: PlannedStatus;
  transactedAt: string;
  transDate: string;
  referenceNumber: string | null;
  debitAmount: number;
  creditAmount: number;
  balance: number | null;
  description: string | null;
  correspondentName: string | null;
  /** Dòng nằm trong khoảng tính `computedClosing`; giao diện dùng khi người dùng chọn thêm hoặc bớt dòng. */
  countsInClosing: boolean;
  /** Dòng `UPDATE`: trường nào đổi, giá trị cũ và mới. */
  changes: StatementChange[];
  suspectOf: {
    voucherCode: string;
    source: string;
    description: string | null;
  } | null;
}

export interface CashflowImportPreview {
  files: { fileName: string; format: StatementFormat; rowCount: number }[];
  rows: CashflowImportPreviewRow[];
  issues: (StatementIssue & { fileIndex: number })[];
  summary: {
    newCount: number;
    updateCount: number;
    duplicateCount: number;
    suspectCount: number;
    /** Dòng không có số tiền. */
    emptyCount: number;
    errorCount: number;
    newCredit: number;
    newDebit: number;
  };
  balanceCheck: {
    breaks: BalanceBreak[];
    fileClosing: number | null;
    closingAt: string | null;
    computedClosing: number | null;
  };
  /** Khoảng thiếu sao kê của tài khoản nếu import file này (chưa tính dòng nghi trùng). */
  gapsAfter: StatementGapReport;
}

export interface CashflowImportBatchRow {
  id: string;
  sourceType: 'BANK' | 'CASH';
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  dateFrom: string | null;
  dateTo: string | null;
  createdAt: Date;
  createdByName: string | null;
  rolledBackAt: Date | null;
  rolledBackByName: string | null;
  files: { id: string; fileName: string }[];
}

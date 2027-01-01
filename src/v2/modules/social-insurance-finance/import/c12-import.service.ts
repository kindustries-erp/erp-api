import { Injectable } from '@nestjs/common';
import {
  AbstractXlsxImportService,
  type ImportColumnDef,
  type ImportParsedRow,
  type ImportRowError,
  type ImportSchema,
  type ImportUploadedFile,
} from '@/v2/core/engines/xlsx';
import {
  type InsuranceSheet,
  SocialInsuranceService,
} from '../services/social-insurance.service';
import type { C12Row } from '../social-insurance.types';

export interface C12ImportCtx {
  month: string;
  branchId: string;
  fileName: string;
  actorId: string | null;
}

export interface C12ImportResult {
  dryRun: boolean;
  totalRows: number;
  errorCount: number;
  warningCount: number;
  errors: ImportRowError[];
  warnings: ImportRowError[];
  employees: number;
}

type Row = ImportParsedRow<C12Row>;

const digits = (value: unknown) => {
  if (value === null || value === undefined) return value;
  const text = String(value as string | number).replace(/\D/g, '');
  return text || null;
};
const money = (
  key: 'base' | 'amount',
  header: string,
  aliases: string[],
): ImportColumnDef<C12Row> => ({
  key,
  header,
  aliases,
  type: 'number',
  required: true,
  // Truy giảm, hoàn trả có thể là số âm
  min: key === 'base' ? 0 : -10_000_000_000,
  max: 10_000_000_000,
  width: 18,
});

/** Nạp danh sách đóng theo từng người kèm thông báo C12. Nạp lại thì thay cả tháng. */
@Injectable()
export class C12ImportService extends AbstractXlsxImportService<
  C12Row,
  C12ImportCtx,
  { learned: number }
> {
  protected readonly schema: ImportSchema<C12Row> = {
    columns: [
      {
        key: 'code',
        header: 'Mã số BHXH',
        aliases: ['Mã BHXH', 'Số sổ BHXH', 'Mã số'],
        type: 'string',
        width: 16,
        // Excel bỏ số 0 đầu khi ô là kiểu số
        transform: (v) => {
          const text = digits(v);
          return typeof text === 'string' ? text.padStart(10, '0') : text;
        },
        validate: (v) =>
          v === null || (typeof v === 'string' && v.length === 10)
            ? null
            : 'phải gồm 10 chữ số',
      },
      {
        key: 'nationalId',
        header: 'Số CCCD',
        aliases: ['CCCD', 'Số CMND/CCCD', 'Căn cước công dân'],
        type: 'string',
        width: 18,
        transform: digits,
      },
      {
        key: 'fullName',
        header: 'Họ và tên',
        aliases: ['Họ tên', 'Tên người lao động'],
        type: 'string',
        required: true,
        maxLength: 255,
        width: 28,
      },
      money('base', 'Mức đóng', ['Tiền lương đóng BHXH', 'Mức lương đóng']),
      money('amount', 'Số tiền phải đóng', ['Số phải đóng', 'Tổng cộng']),
    ],
  };

  constructor(private readonly insurance: SocialInsuranceService) {
    super();
  }

  async import(
    file: ImportUploadedFile,
    dryRun: boolean,
    ctx: C12ImportCtx,
  ): Promise<C12ImportResult> {
    const outcome = await this.run(file, { dryRun, ctx });
    const preview = 'result' in outcome ? outcome.preview : outcome;
    return {
      dryRun: preview.dryRun,
      totalRows: preview.totalRows,
      errorCount: preview.errorCount,
      warningCount: preview.warningCount,
      errors: preview.errors,
      warnings: preview.warnings,
      employees: preview.totalRows - preview.errorCount,
    };
  }

  /** File mẫu điền sẵn số của ERP để HCNS dán số C12 đè lên. */
  template(sheet: InsuranceSheet): Promise<Buffer> {
    return this.buildTemplate({
      sheetName: 'C12',
      exampleRows: sheet.rows
        .filter((r) => r.total !== null)
        .map((r) => ({
          code: r.code,
          fullName: r.fullName,
          base: r.base ?? 0,
          amount: r.total ?? 0,
        })),
    });
  }

  protected commit(rows: Row[], ctx: C12ImportCtx) {
    return this.insurance.saveStatement(
      {
        month: ctx.month,
        branchId: ctx.branchId,
        fileName: ctx.fileName,
        rows: rows.map(({ data }) => ({
          code: data.code ?? null,
          nationalId: data.nationalId ?? null,
          fullName: data.fullName,
          base: data.base,
          amount: data.amount,
        })),
      },
      ctx.actorId,
    );
  }
}

import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ITEM_KINDS, type ItemKind } from '@/v2/core/engines/payroll';
import {
  AbstractXlsxImportService,
  type ImportParsedRow,
  type ImportRowError,
  type ImportSchema,
  type ImportUploadedFile,
} from '@/v2/core/engines/xlsx';
import { assertMonth, assertOpenFrom } from '../helpers/payroll-period.helper';
import {
  type ItemInput,
  PayrollItemService,
} from '../services/payroll-item.service';
import { PayrollSheetService } from '../services/payroll-sheet.service';
import {
  importResult,
  ITEM_LABEL,
  moneyColumn,
  type PayrollImportCtx,
  personColumns,
  unknownPerson,
} from './payroll-import.helper';

type ItemRow = { employeeCode: string; fullName: string | null } & Record<
  ItemKind,
  number | null
>;
type Row = ImportParsedRow<ItemRow>;

/** Nạp hoa hồng, thưởng, tạm ứng: mỗi người một dòng. Ô trống giữ số đang có, ô 0 là xóa. */
@Injectable()
export class PayrollItemImportService extends AbstractXlsxImportService<
  ItemRow,
  PayrollImportCtx,
  { saved: number; removed: number }
> {
  protected readonly schema: ImportSchema<ItemRow> = {
    uniqueBy: ['employeeCode'],
    columns: [
      ...personColumns<ItemRow>(),
      ...ITEM_KINDS.map((kind) => moneyColumn<ItemRow>(kind, ITEM_LABEL[kind])),
    ],
  };

  constructor(
    private readonly dataSource: DataSource,
    private readonly sheets: PayrollSheetService,
    private readonly items: PayrollItemService,
  ) {
    super();
  }

  async import(
    file: ImportUploadedFile,
    dryRun: boolean,
    ctx: PayrollImportCtx,
  ) {
    assertMonth(ctx.month);
    await assertOpenFrom(this.dataSource.manager, [ctx.branchId], ctx.month);
    const outcome = await this.run(file, { dryRun, ctx });
    return importResult('result' in outcome ? outcome.preview : outcome);
  }

  async template(month: string, branchId: string): Promise<Buffer> {
    const { lines } = await this.sheets.sheet(month, branchId);
    return this.buildTemplate({
      sheetName: 'Khoan_phat_sinh',
      exampleRows: lines.map((line) => ({
        employeeCode: line.employeeCode,
        fullName: line.fullName,
        ...Object.fromEntries(line.items.map((i) => [i.kind, i.amount])),
      })),
    });
  }

  protected async validateBusiness(
    rows: Row[],
    ctx: PayrollImportCtx,
  ): Promise<ImportRowError[]> {
    const ids = await this.idsOf(ctx);
    return rows
      .filter(({ data }) => !ids.has(data.employeeCode))
      .map(({ rowNumber, data }) =>
        unknownPerson(
          rowNumber,
          data.employeeCode,
          'chưa có hồ sơ lương ở chi nhánh này',
        ),
      );
  }

  protected async summarize(rows: Row[], ctx: PayrollImportCtx) {
    const items = toItems(rows, await this.idsOf(ctx));
    return { employees: new Set(items.map((i) => i.employeeId)).size };
  }

  protected async commit(rows: Row[], ctx: PayrollImportCtx) {
    const items = toItems(rows, await this.idsOf(ctx));
    return this.items.save(ctx.month, ctx.branchId, items, ctx.actor.actorId);
  }

  private async idsOf(ctx: PayrollImportCtx): Promise<Map<string, string>> {
    const { lines } = await this.sheets.sheet(ctx.month, ctx.branchId);
    return new Map(
      lines.map((l) => [l.employeeCode.toUpperCase(), l.employeeId]),
    );
  }
}

const toItems = (rows: Row[], ids: Map<string, string>): ItemInput[] =>
  rows.flatMap(({ data }) => {
    const employeeId = ids.get(data.employeeCode);
    if (!employeeId) return [];
    return ITEM_KINDS.flatMap((kind) => {
      const amount = data[kind];
      return amount === null || amount === undefined
        ? []
        : [{ employeeId, kind, amount }];
    });
  });

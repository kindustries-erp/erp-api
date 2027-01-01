import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  type PayAllowance,
  TAX_METHODS,
  type TaxMethod,
} from '@/v2/core/engines/payroll';
import {
  AbstractXlsxImportService,
  ImportErrorCode,
  type ImportParsedRow,
  type ImportRowError,
  type ImportSchema,
  type ImportUploadedFile,
} from '@/v2/core/engines/xlsx';
import { assertMonth, assertOpenFrom } from '../helpers/payroll-period.helper';
import type { ProfileInput, ProfileListRow } from '../payroll.types';
import { PayrollProfileService } from '../services/payroll-profile.service';
import {
  importResult,
  moneyColumn,
  type PayrollImportCtx,
  personColumns,
  TAX_LABEL,
  unknownPerson,
} from './payroll-import.helper';

interface ProfileImportRow {
  employeeCode: string;
  fullName: string | null;
  baseSalary: number | null;
  insuranceSalary: number | null;
  meal: number | null;
  otherAllowance: number | null;
  dependents: number | null;
  tax: string | null;
}
type Row = ImportParsedRow<ProfileImportRow>;

const MEAL = 'Tiền ăn';
const OTHER = 'Phụ cấp khác';
const TAX_BY_LABEL = new Map<string, TaxMethod>(
  TAX_METHODS.map((m) => [TAX_LABEL[m].toLowerCase(), m]),
);

/** Nạp hồ sơ lương cho tháng đang chọn. Ô trống giữ giá trị của hồ sơ đang hiệu lực. */
@Injectable()
export class PayrollProfileImportService extends AbstractXlsxImportService<
  ProfileImportRow,
  PayrollImportCtx,
  { saved: number }
> {
  protected readonly schema: ImportSchema<ProfileImportRow> = {
    uniqueBy: ['employeeCode'],
    columns: [
      ...personColumns<ProfileImportRow>(),
      moneyColumn('baseSalary', 'Lương tháng', ['Lương', 'Lương cơ bản']),
      {
        ...moneyColumn<ProfileImportRow>('insuranceSalary', 'Mức đóng BHXH'),
        note: '0 là không tham gia bảo hiểm',
      },
      moneyColumn('meal', MEAL),
      moneyColumn('otherAllowance', OTHER),
      {
        key: 'dependents',
        header: 'Người phụ thuộc',
        type: 'number',
        min: 0,
        max: 20,
        width: 16,
        validate: (v) =>
          v === null || Number.isInteger(v) ? null : 'phải là số nguyên',
      },
      {
        key: 'tax',
        header: 'Cách tính thuế',
        type: 'enum',
        enumValues: TAX_METHODS.map((m) => TAX_LABEL[m]),
        width: 18,
      },
    ],
  };

  constructor(
    private readonly dataSource: DataSource,
    private readonly profiles: PayrollProfileService,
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
    const rows = await this.profiles.list(month, branchId);
    return this.buildTemplate({
      sheetName: 'Ho_so_luong',
      exampleRows: rows.filter((r) => !r.paidBy).map(templateRow),
    });
  }

  protected async validateBusiness(
    rows: Row[],
    ctx: PayrollImportCtx,
  ): Promise<ImportRowError[]> {
    const people = await this.peopleOf(ctx);
    return rows.flatMap(({ rowNumber, data }) => {
      const person = people.get(data.employeeCode);
      if (!person || person.paidBy) {
        return [
          unknownPerson(
            rowNumber,
            data.employeeCode,
            person
              ? `đang do ${person.paidBy} trả lương`
              : 'không có trong Nhân sự của chi nhánh',
          ),
        ];
      }
      return data.baseSalary === null && !person.profile
        ? [
            {
              row: rowNumber,
              key: 'baseSalary',
              column: 'Lương tháng',
              code: ImportErrorCode.BUSINESS,
              message: 'Người chưa có hồ sơ thì phải điền lương tháng',
            },
          ]
        : [];
    });
  }

  protected async summarize(rows: Row[], ctx: PayrollImportCtx) {
    return {
      employees: toProfiles(rows, await this.peopleOf(ctx), ctx).length,
    };
  }

  protected async commit(rows: Row[], ctx: PayrollImportCtx) {
    const inputs = toProfiles(rows, await this.peopleOf(ctx), ctx);
    await this.dataSource.transaction(async (m) => {
      for (const input of inputs) {
        await this.profiles.write(m, input, ctx.actor);
      }
    });
    return { saved: inputs.length };
  }

  private async peopleOf(ctx: PayrollImportCtx) {
    const rows = await this.profiles.list(ctx.month, ctx.branchId);
    return new Map(rows.map((r) => [r.employeeCode.toUpperCase(), r]));
  }
}

const amountOf = (person: ProfileListRow, name: string) =>
  person.profile?.allowances.find((a) => a.name === name)?.amount;

function templateRow(person: ProfileListRow): Partial<ProfileImportRow> {
  const { profile } = person;
  return {
    employeeCode: person.employeeCode,
    fullName: person.fullName,
    ...(profile && {
      baseSalary: profile.baseSalary,
      insuranceSalary: profile.insured ? profile.insuranceSalary : 0,
      meal: amountOf(person, MEAL),
      otherAllowance: amountOf(person, OTHER),
      dependents: profile.dependents,
      tax: TAX_LABEL[profile.taxMethod],
    }),
  };
}

/** Thay số của đúng loại phụ cấp trong file, giữ cách tính và các loại khác; 0 là bỏ loại đó. */
function withAllowance(
  list: PayAllowance[],
  name: string,
  amount: number | null,
): PayAllowance[] {
  if (amount === null) return list;
  const current = list.find((a) => a.name === name);
  const rest = list.filter((a) => a.name !== name);
  return amount
    ? [...rest, { taxable: true, byWorkDays: false, ...current, name, amount }]
    : rest;
}

/** Người mới: hợp đồng chính thức thì đóng bảo hiểm và tính thuế lũy tiến, còn lại khấu trừ thẳng. */
function toProfiles(
  rows: Row[],
  people: Map<string, ProfileListRow>,
  ctx: PayrollImportCtx,
): ProfileInput[] {
  return rows.flatMap(({ data }) => {
    const person = people.get(data.employeeCode);
    if (!person || person.paidBy) return [];
    const { profile } = person;
    const official = person.employmentType === 'OFFICIAL';
    const baseSalary = data.baseSalary ?? profile?.baseSalary ?? 0;
    const insuranceSalary =
      data.insuranceSalary ??
      (profile
        ? profile.insured
          ? profile.insuranceSalary
          : 0
        : official
          ? baseSalary
          : 0);
    return [
      {
        employeeId: person.employeeId,
        branchId: ctx.branchId,
        effectiveFrom: ctx.month,
        baseSalary,
        insured: insuranceSalary > 0,
        insuranceSalary,
        allowances: withAllowance(
          withAllowance(profile?.allowances ?? [], MEAL, data.meal),
          OTHER,
          data.otherAllowance,
        ),
        dependents: data.dependents ?? profile?.dependents ?? 0,
        taxMethod:
          TAX_BY_LABEL.get((data.tax ?? '').toLowerCase()) ??
          profile?.taxMethod ??
          (official ? 'PROGRESSIVE' : 'FLAT'),
        costSplits: profile?.costSplits ?? [],
        note: profile?.note ?? null,
      },
    ];
  });
}

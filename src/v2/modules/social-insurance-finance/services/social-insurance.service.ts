import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { dateOf, shiftMonth } from '@/v2/core/engines/payroll';
import {
  type PayrollBranch,
  type PayrollSheet,
  PayrollSheetService,
} from '@/v2/modules/payroll-finance';
import { SocialInsuranceCode } from '../entities/social-insurance-code.entity';
import { SocialInsuranceStatement } from '../entities/social-insurance-statement.entity';
import { changesOf, compareC12, matchC12 } from '../helpers/c12-compare.engine';
import { loadPeople } from '../helpers/social-insurance.sql';
import type {
  C12Row,
  ChangeRow,
  CompareRow,
  Contribution,
} from '../social-insurance.types';

const FIRST_MONTH = '2027-01';

export interface InsuranceSheet {
  period: string;
  branch: PayrollBranch;
  /** Lương chưa chốt thì số đóng còn có thể đổi. */
  payrollLocked: boolean;
  statement: { fileName: string; uploadedAt: Date } | null;
  rows: CompareRow[];
  /** `null` ở tháng đầu tiên vì chưa có tháng trước để so. */
  changes: ChangeRow[] | null;
  totals: {
    people: number;
    base: number;
    employee: number;
    employer: number;
    total: number;
    c12Amount: number | null;
    /** Số dòng lệch giữa ERP và C12. */
    mismatches: number;
    missingCodes: number;
  };
}

/** Bảng đóng BHXH theo tháng lấy từ bảng lương, và so với C12 của cơ quan BHXH. */
@Injectable()
export class SocialInsuranceService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly payroll: PayrollSheetService,
  ) {}

  async sheet(month: string, branchId: string): Promise<InsuranceSheet> {
    const m = this.dataSource.manager;
    const payroll = await this.payroll.sheet(month, branchId);
    const previous =
      month > FIRST_MONTH
        ? await this.payroll.sheet(shiftMonth(month, -1), branchId)
        : null;
    const insured = [...payroll.lines, ...(previous?.lines ?? [])];
    const people = await loadPeople(m, branchId, [
      ...new Set(insured.map((l) => l.employeeId)),
    ]);
    const codes = new Map(people.map((p) => [p.employeeId, p.code]));
    const statement = await this.statementOf(month, branchId);
    const ours = contributionsOf(payroll, codes);
    const rows = compareC12(
      ours,
      statement && matchC12(statement.rows, people),
      new Map(people.map((p) => [p.employeeId, p.employeeCode])),
      statement?.notes ?? {},
    );
    const total = (pick: (c: Contribution) => number) =>
      ours.reduce((t, c) => t + pick(c), 0);
    return {
      period: month,
      branch: payroll.branch,
      payrollLocked: payroll.status === 'LOCKED',
      statement: statement && {
        fileName: statement.fileName,
        uploadedAt: statement.uploadedAt,
      },
      rows,
      changes: previous && changesOf(contributionsOf(previous, codes), ours),
      totals: {
        people: ours.length,
        base: total((c) => c.base),
        employee: total((c) => c.employee),
        employer: total((c) => c.employer),
        total: total((c) => c.total),
        c12Amount:
          statement && statement.rows.reduce((t, r) => t + r.amount, 0),
        mismatches: rows.filter((r) => r.status && r.status !== 'MATCH').length,
        missingCodes: ours.filter((c) => !c.code).length,
      },
    };
  }

  /** Mỗi chi nhánh một dòng; cộng lại là tổng công ty. */
  async overview(month: string, branchId?: string) {
    const { branches } = await this.payroll.overview(month, branchId);
    const rows: (InsuranceSheet['totals'] &
      Pick<InsuranceSheet, 'branch' | 'payrollLocked' | 'statement'>)[] = [];
    for (const { branch } of branches) {
      const sheet = await this.sheet(month, branch.id);
      rows.push({
        branch: sheet.branch,
        payrollLocked: sheet.payrollLocked,
        statement: sheet.statement,
        ...sheet.totals,
      });
    }
    return { period: month, branches: rows };
  }

  /** Thay C12 của tháng, rồi lưu mã số BHXH cho người đã nối chắc chắn mà chưa có mã. */
  async saveStatement(
    input: {
      month: string;
      branchId: string;
      fileName: string;
      rows: C12Row[];
    },
    actorId: string | null,
  ): Promise<{ learned: number }> {
    const { month, branchId, fileName, rows } = input;
    const { lines } = await this.payroll.sheet(month, branchId);
    return this.dataSource.transaction(async (m) => {
      await m.query(
        `INSERT INTO social_insurance_statements_finance
           (branch_id, period, file_name, rows, uploaded_by, uploaded_at)
         VALUES ($1, $2::date, $3, $4::jsonb, $5, now())
         ON CONFLICT (branch_id, period) DO UPDATE SET file_name = EXCLUDED.file_name,
           rows = EXCLUDED.rows, uploaded_by = EXCLUDED.uploaded_by,
           uploaded_at = now(), updated_at = now(),
           extra_data = social_insurance_statements_finance.extra_data - 'removedAt' - 'removedBy'`,
        [
          branchId,
          dateOf(month, 1),
          fileName.slice(0, 255),
          JSON.stringify(rows),
          actorId,
        ],
      );
      const people = await loadPeople(
        m,
        branchId,
        lines.map((l) => l.employeeId),
      );
      const known = new Set(
        people.filter((p) => p.code).map((p) => p.employeeId),
      );
      const fresh = matchC12(rows, people).filter(
        (r) => r.code && r.employeeId && !known.has(r.employeeId),
      );
      let learned = 0;
      for (const { employeeId, code } of fresh) {
        const added = (await m.query(
          `INSERT INTO social_insurance_codes_finance (employee_id, code, updated_by)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id`,
          [employeeId, code, actorId],
        )) as unknown[];
        learned += added.length;
      }
      return { learned };
    });
  }

  /** Gỡ C12 nạp nhầm: chỉ đánh dấu, dữ liệu cũ còn nguyên; nạp lại thì bỏ dấu. */
  async removeStatement(
    month: string,
    branchId: string,
    actorId: string | null,
  ): Promise<{ removed: true }> {
    const [, affected] = (await this.dataSource.query(
      `UPDATE social_insurance_statements_finance
          SET extra_data = extra_data || jsonb_build_object('removedAt', now(), 'removedBy', $3::text),
              updated_at = now()
        WHERE branch_id = $1 AND period = $2::date AND NOT extra_data ? 'removedAt'`,
      [branchId, dateOf(month, 1), actorId],
    )) as [unknown, number];
    if (!affected) throw new NotFoundException('Tháng này chưa nạp C12');
    return { removed: true };
  }

  async saveNote(
    month: string,
    branchId: string,
    key: string,
    note: string | null,
  ): Promise<{ key: string }> {
    const text = note?.trim();
    const [, affected] = (await this.dataSource.query(
      text
        ? `UPDATE social_insurance_statements_finance
              SET notes = notes || jsonb_build_object($3::text, $4::text), updated_at = now()
            WHERE branch_id = $1 AND period = $2::date AND NOT extra_data ? 'removedAt'`
        : `UPDATE social_insurance_statements_finance
              SET notes = notes - $3::text, updated_at = now()
            WHERE branch_id = $1 AND period = $2::date AND NOT extra_data ? 'removedAt'`,
      [branchId, dateOf(month, 1), key, ...(text ? [text] : [])],
    )) as [unknown, number];
    if (!affected) throw new NotFoundException('Tháng này chưa nạp C12');
    return { key };
  }

  /** Ghi hoặc xóa mã số BHXH của một nhân viên thuộc chi nhánh. */
  async saveCode(
    input: {
      month: string;
      branchId: string;
      employeeId: string;
      code: string;
    },
    actorId: string | null,
  ): Promise<{ employeeId: string }> {
    const { month, branchId, employeeId } = input;
    const code = input.code.trim();
    if (code && !/^\d{10}$/.test(code)) {
      throw new BadRequestException('Mã số BHXH gồm 10 chữ số');
    }
    const { lines } = await this.payroll.sheet(month, branchId);
    return this.dataSource.transaction(async (m) => {
      const people = await loadPeople(
        m,
        branchId,
        lines.map((l) => l.employeeId),
      );
      if (!people.some((p) => p.employeeId === employeeId)) {
        throw new NotFoundException('Nhân viên không thuộc chi nhánh này');
      }
      await m.delete(SocialInsuranceCode, { employeeId });
      if (!code) return { employeeId };
      if (await m.findOne(SocialInsuranceCode, { where: { code } })) {
        throw new ConflictException('Mã số này đang gán cho người khác');
      }
      await m.save(
        m.create(SocialInsuranceCode, {
          employeeId,
          code,
          updatedBy: actorId,
          extraData: {},
        }),
      );
      return { employeeId };
    });
  }

  private async statementOf(month: string, branchId: string) {
    const row = await this.dataSource.manager.findOne(
      SocialInsuranceStatement,
      { where: { branchId, period: dateOf(month, 1) } },
    );
    return row?.extraData?.removedAt ? null : row;
  }
}

function contributionsOf(
  sheet: PayrollSheet,
  codes: Map<string, string | null>,
): Contribution[] {
  return sheet.lines.flatMap((line) => {
    const { insurance } = line.result;
    if (!insurance.base) return [];
    const employer = insurance.employerTotal - insurance.employer.union;
    return [
      {
        employeeId: line.employeeId,
        employeeCode: line.employeeCode,
        fullName: line.fullName,
        code: codes.get(line.employeeId) ?? null,
        base: insurance.base,
        employee: insurance.employeeTotal,
        employer,
        total: insurance.employeeTotal + employer,
      },
    ];
  });
}

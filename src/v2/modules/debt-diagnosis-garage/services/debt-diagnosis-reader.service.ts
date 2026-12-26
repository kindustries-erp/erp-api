import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { DiagnosisCoverage } from '../dto/debt-diagnosis-response.dto';
import {
  DIAGNOSIS_BANK_LINES_SQL,
  DIAGNOSIS_CASES_SQL,
  DIAGNOSIS_CONFIRMATIONS_SQL,
  DIAGNOSIS_COVERAGE_SQL,
  DIAGNOSIS_DEBTS_SQL,
  DIAGNOSIS_INVOICES_SQL,
  DIAGNOSIS_LINE_USAGE_SQL,
  DIAGNOSIS_LINE_VOUCHERS_SQL,
  DIAGNOSIS_RECEIPTS_SQL,
  DIAGNOSIS_SUBJECTS_SQL,
} from '../helpers/diagnosis.sql';
import type {
  DiagnosisBankLine,
  DiagnosisCase,
  DiagnosisDebt,
  DiagnosisInput,
  DiagnosisInvoice,
  DiagnosisParty,
  DiagnosisReceipt,
} from '../helpers/diagnosis.types';
import type { DiagnosisSubject } from '../helpers/question-subject.rules';

/** Khách thường đặt cọc trước khi lập phiếu. */
const DAYS_BEFORE_CASE = 60;

type OfCase<T> = T & { case_id: string };
type RawLine = Omit<
  DiagnosisBankLine,
  'usedByOthers' | 'usedByCaseCodes' | 'receiptCodes' | 'confirmation'
>;
interface UsageRow {
  line_id: string;
  case_id: string;
  case_code: string | null;
  amount: number;
}
interface LineVoucherRow {
  line_id: string;
  code: string;
}
interface ConfirmationRow {
  id: string;
  case_id: string;
  management_id: string;
  party: DiagnosisParty;
  byName: string | null;
  at: Date | string;
}

export const daysBefore = (day: string, days: number): string =>
  new Date(Date.parse(day) - days * 86_400_000).toISOString().slice(0, 10);

const ofCase = <T>(rows: OfCase<T>[], caseId: string) =>
  rows.filter((r) => r.case_id === caseId);

/** Đọc dữ liệu cho chẩn đoán công nợ garage. Chỉ SELECT. */
@Injectable()
export class DebtDiagnosisReaderService {
  constructor(private readonly dataSource: DataSource) {}

  subjects(branchId?: string): Promise<DiagnosisSubject[]> {
    return this.rows(DIAGNOSIS_SUBJECTS_SQL, [branchId ?? null]);
  }

  async coverage(branchId?: string): Promise<DiagnosisCoverage> {
    const [row] = await this.rows<DiagnosisCoverage>(DIAGNOSIS_COVERAGE_SQL, [
      branchId ?? null,
    ]);
    return row ?? { bankTo: null, cashTo: null };
  }

  /** Trả theo đúng thứ tự `caseIds`; phiếu ngoài chi nhánh bị bỏ. */
  async inputs(
    caseIds: string[],
    branchId?: string,
  ): Promise<DiagnosisInput[]> {
    const found = await this.rows<DiagnosisCase>(DIAGNOSIS_CASES_SQL, [
      branchId ?? null,
      caseIds,
    ]);
    if (!found.length) return [];
    const ids = found.map((c) => c.id);
    const [debts, invoices, receipts, confirmations] = await Promise.all([
      this.rows<OfCase<DiagnosisDebt>>(DIAGNOSIS_DEBTS_SQL, [ids]),
      this.rows<OfCase<DiagnosisInvoice>>(DIAGNOSIS_INVOICES_SQL, [ids]),
      this.rows<OfCase<DiagnosisReceipt>>(DIAGNOSIS_RECEIPTS_SQL, [ids]),
      this.rows<ConfirmationRow>(DIAGNOSIS_CONFIRMATIONS_SQL, [ids]),
    ]);
    const firstDay = found.map((c) => c.issuedDate).sort()[0];
    const pinned = [
      ...receipts.map((r) => r.linkedLineId),
      ...confirmations.map((c) => c.management_id),
    ].filter((id): id is string => !!id);
    const lines = await this.rows<RawLine>(DIAGNOSIS_BANK_LINES_SQL, [
      branchId ?? null,
      daysBefore(firstDay, DAYS_BEFORE_CASE),
      pinned,
    ]);
    const lineIds = lines.map((l) => l.id);
    const [usage, vouchers] = await Promise.all([
      this.rows<UsageRow>(DIAGNOSIS_LINE_USAGE_SQL, [lineIds]),
      this.rows<LineVoucherRow>(DIAGNOSIS_LINE_VOUCHERS_SQL, [lineIds]),
    ]);
    const linked = lines.map((l) => ({
      ...l,
      receiptCodes: vouchers
        .filter((v) => v.line_id === l.id)
        .map((v) => v.code),
    }));
    const byId = new Map(found.map((c) => [c.id, c]));
    return caseIds.flatMap((id) => {
      const c = byId.get(id);
      if (!c) return [];
      return [
        {
          case: c,
          debts: ofCase(debts, id),
          invoices: ofCase(invoices, id),
          receipts: ofCase(receipts, id),
          bankLines: this.linesOf(c, linked, usage, confirmations, pinned),
        },
      ];
    });
  }

  private linesOf(
    c: DiagnosisCase,
    lines: (RawLine & { receiptCodes: string[] })[],
    usage: UsageRow[],
    confirmations: ConfirmationRow[],
    pinned: string[],
  ): DiagnosisBankLine[] {
    const from = daysBefore(c.issuedDate, DAYS_BEFORE_CASE);
    return lines
      .filter((l) => l.date >= from || pinned.includes(l.id))
      .map((l) => {
        const others = usage.filter(
          (u) => u.line_id === l.id && u.case_id !== c.id,
        );
        const mark = confirmations.find(
          (f) => f.management_id === l.id && f.case_id === c.id,
        );
        return {
          ...l,
          usedByOthers: others.reduce((total, u) => total + u.amount, 0),
          usedByCaseCodes: others.flatMap((u) =>
            u.case_code ? [u.case_code] : [],
          ),
          confirmation: mark
            ? {
                id: mark.id,
                party: mark.party,
                byName: mark.byName,
                at: new Date(mark.at).toISOString(),
              }
            : null,
        };
      });
  }

  private rows<T>(sql: string, params: unknown[]): Promise<T[]> {
    return this.dataSource.query(sql, params);
  }
}

import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { PostingSource, RuleSide } from '@/v2/core/flows/posting';
import { PostingRuleReaderService } from '@/v2/modules/posting-rules-finance/services/posting-rule-reader.service';
import { PostingLineBag } from '../../helpers/stock-ledger-lines.helper';
import {
  type StockDocumentHeaderRow,
  StockDocumentPostingBase,
  toStockSource,
} from './stock-document-posting.base';

/** Tài khoản của bút toán lương. Bảo hiểm gộp vào 3383 cho khớp quy tắc của phiếu chi BHXH. */
export const PAYROLL_ACCOUNTS = {
  expense: '6421',
  payable: '334',
  insurance: '3383',
  tax: '3335',
  advance: '141',
  penalty: '711',
} as const;
export type PayrollAccounts = Partial<
  Record<keyof typeof PAYROLL_ACCOUNTS, string>
>;

/** Số gộp của cả kỳ, không có dòng nào của từng người. */
export type PayrollRunHeaderRow = StockDocumentHeaderRow & {
  branch_id: string;
  gross: string | number;
  insurance_employee: string | number;
  insurance_employer: string | number;
  tax: string | number;
  costs: { branchId: string; amount: number }[];
  deductions: { kind: string; amount: number }[];
};

/**
 * Kỳ lương đã chốt: Nợ chi phí ở chi nhánh chịu chi phí, Có 334 ở chi nhánh trả lương; rồi trừ vào 334 phần bảo hiểm,
 * thuế, tạm ứng, phạt. Khoản "Trừ khác" không biết bản chất nên vào tài khoản tạm để kế toán chọn. Tài khoản chưa có
 * trong danh mục cũng vào tài khoản tạm, chưa duyệt được.
 */
export function toPayrollRunSource(
  header: PayrollRunHeaderRow,
  accounts: PayrollAccounts,
  bookTransferAccountId: string | null,
): PostingSource | null {
  const bag = new PostingLineBag();
  const own = header.branch_id;
  const add = (
    side: RuleSide,
    account: keyof PayrollAccounts | null,
    amount: string | number,
    branchId = own,
  ) => {
    const id = account && accounts[account];
    if (id) bag.add(side, id, amount, 1, branchId);
    else bag.addTemp(side, amount, 1, branchId);
  };
  for (const cost of header.costs) {
    add('DEBIT', 'expense', cost.amount, cost.branchId);
  }
  const withheld = (
    credit: keyof PayrollAccounts | null,
    amount: string | number,
  ) => {
    add('DEBIT', 'payable', amount);
    add('CREDIT', credit, amount);
  };
  add('CREDIT', 'payable', header.gross);
  add('CREDIT', 'insurance', header.insurance_employer);
  withheld('insurance', header.insurance_employee);
  withheld('tax', header.tax);
  for (const { kind, amount } of header.deductions) {
    withheld(
      kind === 'ADVANCE' ? 'advance' : kind === 'PENALTY' ? 'penalty' : null,
      amount,
    );
  }
  const source = toStockSource(
    'PAYROLL_RUN',
    'OUT',
    header,
    bag,
    'Lương và bảo hiểm',
  );
  return (
    source && {
      ...source,
      branchIds: [...new Set([own, ...header.costs.map((c) => c.branchId)])],
      linesCarryBranch: true,
      bookTransferAccountId,
    }
  );
}

@Injectable()
export class PayrollRunPostingAdapter extends StockDocumentPostingBase<PayrollRunHeaderRow> {
  readonly sourceType = 'PAYROLL_RUN' as const;
  protected readonly headerSql = `
    SELECT r.id, 'BL-' || to_char(r.period, 'YYYYMM') || '-' || b.code AS document_no,
           to_char(r.period + INTERVAL '1 month - 1 day', 'YYYY-MM-DD') AS entry_date,
           NULL AS partner_name, r.branch_id, r.totals->>'gross' AS gross,
           r.totals->>'employeeInsurance' AS insurance_employee,
           r.totals->>'employerInsurance' AS insurance_employer, r.totals->>'tax' AS tax,
           (SELECT coalesce(jsonb_agg(x), '[]') FROM (
              SELECT c->>'branchId' AS "branchId", sum((c->>'amount')::numeric) AS amount
                FROM payroll_run_lines_finance l, jsonb_array_elements(l.detail->'costs') c
               WHERE l.run_id = r.id GROUP BY 1 ORDER BY 1) x) AS costs,
           (SELECT coalesce(jsonb_agg(x), '[]') FROM (
              SELECT i->>'kind' AS kind, sum((i->>'amount')::numeric) AS amount
                FROM payroll_run_lines_finance l, jsonb_array_elements(l.detail->'items') i
               WHERE l.run_id = r.id AND i->>'kind' IN ('ADVANCE', 'PENALTY', 'OTHER_DEDUCTION')
               GROUP BY 1 ORDER BY 1) x) AS deductions
      FROM payroll_runs_finance r
      JOIN branches_management b ON b.id = r.branch_id
     WHERE r.is_deleted = false`;

  constructor(private readonly rules: PostingRuleReaderService) {
    super();
  }

  protected async build(
    manager: EntityManager,
    headers: PayrollRunHeaderRow[],
  ): Promise<(PostingSource | null)[]> {
    const { bookTransferId } = await this.rules.defaults(manager);
    const rows: { id: string; code: string }[] = await manager.query(
      `SELECT id, account_code AS code FROM chart_of_accounts_management
        WHERE account_code = ANY($1) AND is_deleted = false AND is_active`,
      [Object.values(PAYROLL_ACCOUNTS)],
    );
    const accounts = Object.fromEntries(
      Object.entries(PAYROLL_ACCOUNTS).map(([key, code]) => [
        key,
        rows.find((r) => r.code === code)?.id,
      ]),
    ) as PayrollAccounts;
    return headers.map((header) =>
      toPayrollRunSource(header, accounts, bookTransferId ?? null),
    );
  }
}

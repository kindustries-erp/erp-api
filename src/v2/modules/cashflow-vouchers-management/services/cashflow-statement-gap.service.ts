import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import { MASTER_TABLES } from '../helpers/cashflow-master.sql';
import { vnDateOf } from '../helpers/statement-import.helper';
import {
  findStatementGaps,
  type GapOpening,
  type GapRow,
  type StatementGapReport,
} from '../import/statement-gaps';
import type { PlannedRow } from '../import/statement-import.planner';
import type { ImportAccount } from './cashflow-import-reader.service';

/** `postedDate`: ngày ngân hàng ghi sổ, có thể khác ngày giao dịch. */
type DatedRow = GapRow & { postedDate: string | null };

/**
 * Dò khoảng thiếu sao kê của một tài khoản hoặc sổ quỹ. Tính trên mọi dòng của tài khoản, không lọc theo chi nhánh:
 * bỏ bớt dòng sẽ sinh khoảng thiếu giả. Chỉ trả ngày và số tiền, không trả nội dung giao dịch.
 */
@Injectable()
export class CashflowStatementGapService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** `plan`: tính như thể đã import file đang kiểm tra; dòng nghi trùng chưa tính vì người dùng quyết định sau. */
  async find(
    account: Pick<ImportAccount, 'sourceType' | 'id'>,
    plan: PlannedRow[] = [],
  ): Promise<StatementGapReport> {
    const { fk, balanceTable } = MASTER_TABLES[account.sourceType];
    const [saved, [opening]] = await Promise.all([
      this.dataSource.query(
        `SELECT v.id, to_char(v.trans_date, 'YYYY-MM-DD') AS date,
                to_char(v.efd_date AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD') AS "postedDate",
                (v.credit_amount - v.debit_amount)::float8 AS net, v.balance::float8 AS balance
           FROM cashflow_vouchers_management v
          WHERE v.${fk} = $1 AND v.is_deleted = false
          ORDER BY v.trans_date, v.transacted_at, v.id`,
        [account.id],
      ) as Promise<(DatedRow & { id: string })[]>,
      this.dataSource.query(
        `SELECT to_char(b.period_date, 'YYYY-MM-DD') AS "periodDate", b.opening_balance::float8 AS amount
           FROM ${balanceTable} b
          WHERE b.${fk} = $1 AND b.is_deleted = false
          ORDER BY b.period_date ASC LIMIT 1`,
        [account.id],
      ) as Promise<GapOpening[]>,
    ]);

    const updated = new Map(
      plan
        .filter((p) => p.status === 'UPDATE' && p.existing)
        .map((p) => [p.existing?.id, p]),
    );
    const toRow = (p: PlannedRow, keptBalance: number | null): DatedRow => ({
      date: vnDateOf(p.row.transactedAt),
      postedDate: p.row.efdDate && vnDateOf(p.row.efdDate),
      net: p.row.creditAmount - p.row.debitAmount,
      balance: p.row.balance ?? keptBalance,
    });
    const rows: DatedRow[] = [
      ...saved.map((r) => {
        const change = updated.get(r.id);
        return change ? toRow(change, r.balance) : r;
      }),
      ...plan.filter((p) => p.status === 'NEW').map((p) => toRow(p, null)),
    ];
    const report = findStatementGaps(rows, opening ?? null);
    if (report.status !== 'GAPS') return report;
    // Giao dịch quanh nửa đêm có thể ghi sổ khác ngày; số dư nối liền theo ngày ghi sổ thì sao kê vẫn đủ.
    const byPosted = findStatementGaps(
      rows.map((r) => ({ ...r, date: r.postedDate ?? r.date })),
      opening ?? null,
    );
    return byPosted.status === 'COMPLETE' ? byPosted : report;
  }
}

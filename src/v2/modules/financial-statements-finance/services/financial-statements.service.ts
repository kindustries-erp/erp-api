import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';

import type { AccountingRegime } from '@/v2/modules/company-profile-management';
import { B01_CATALOG } from '../constants/b01.catalog';
import { B02_CATALOG } from '../constants/b02.catalog';
import {
  type AccountMonthRow,
  invoiceFlagOfBook,
  type StatementReport,
  type StatementNoteCode,
  type StatementScope,
} from '../constants/financial-statement.types';
import { buildB01Rows } from '../helpers/b01-report.helper';
import { buildB02Rows } from '../helpers/b02-report.helper';
import {
  ACCOUNT_MONTHS_SQL,
  TRIAL_BALANCE_SQL,
} from '../helpers/financial-statement.sql';
import {
  buildTrialBalance,
  type TrialBalance,
  type TrialBalanceAccountRow,
} from '../helpers/trial-balance.helper';

export interface TrialBalanceReport extends TrialBalance {
  dateFrom: string;
  dateTo: string;
  scope: StatementScope;
  notes: StatementNoteCode[];
}

const statusesOf = (scope: StatementScope): string[] =>
  scope.includePending ? ['POSTED', 'PENDING'] : ['POSTED'];

/** Mã ghi chú giới hạn số liệu, web dịch VI/EN và hiện ngay trên báo cáo. */
export const notesOf = (scope: StatementScope): StatementNoteCode[] => [
  scope.includePending ? 'SOURCE_WITH_PENDING' : 'SOURCE_POSTED',
  'NET_RECEIVABLE_PAYABLE',
  'NO_CLOSING_911',
  ...(scope.branchId ? (['UNASSIGNED_BRANCH_EXCLUDED'] as const) : []),
];

/** Báo cáo tài chính V2, chỉ đọc bút toán V2. */
@Injectable()
export class FinancialStatementsService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async trialBalance(
    scope: StatementScope,
    dateFrom: string,
    dateTo: string,
  ): Promise<TrialBalanceReport> {
    const rows: TrialBalanceAccountRow[] = await this.dataSource.query(
      TRIAL_BALANCE_SQL,
      this.params(scope, dateFrom, dateTo),
    );
    return {
      dateFrom,
      dateTo,
      scope,
      notes: notesOf(scope),
      ...buildTrialBalance(rows),
    };
  }

  async b02(
    scope: StatementScope,
    year: number,
    regime: AccountingRegime,
  ): Promise<StatementReport> {
    const { form, lines } = B02_CATALOG[regime];
    const rows = buildB02Rows(lines, await this.months(scope, year));
    return { form, regime, year, scope, rows, notes: notesOf(scope) };
  }

  async b01(
    scope: StatementScope,
    year: number,
    regime: AccountingRegime,
  ): Promise<StatementReport> {
    const catalog = B01_CATALOG[regime];
    const rows = buildB01Rows(catalog, await this.months(scope, year));
    return {
      form: catalog.form,
      regime,
      year,
      scope,
      rows,
      notes: notesOf(scope),
    };
  }

  private months(
    scope: StatementScope,
    year: number,
  ): Promise<AccountMonthRow[]> {
    return this.dataSource.query(
      ACCOUNT_MONTHS_SQL,
      this.params(scope, `${year}-01-01`, `${year}-12-31`),
    );
  }

  private params(scope: StatementScope, from: string, to: string) {
    return [
      from,
      to,
      scope.branchId,
      statusesOf(scope),
      invoiceFlagOfBook(scope.book),
    ];
  }
}

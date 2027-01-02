import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { isBankLoanCounterparty } from '@/common/utils/bank-loan-counterparty';
import { documentPeriod, reconLinkKey } from '@/v2/core/engines/reconciliation';

import { buildFinanceSuggestions } from '../helpers/reconciliation-finance-web-suggestions.rules';
import {
  WEB_ELSEWHERE_SQL,
  WEB_INVOICES_SQL,
  WEB_SOURCES_SQL,
} from '../helpers/reconciliation-finance-web.sql';
import type {
  FinanceWebData,
  FinanceWebInvoice,
  FinanceWebSource,
} from '../helpers/reconciliation-finance-web.types';
import { ReconciliationFinanceDataService } from './reconciliation-finance-data.service';

export interface FinanceWebScope {
  sourceType: 'BANK' | 'CASH';
  dateFrom: string;
  dateTo: string;
  /** Chi nhánh đang chọn; null = mọi chi nhánh. */
  branchId: string | null;
}

/** Giới hạn mỗi loại chứng từ của một phiên. */
export const FINANCE_WEB_MAX_ROWS = 20_000;

type SourceRow = Omit<FinanceWebSource, 'account' | 'loan'> & {
  correspondentAccount: string | null;
  bankAccount: string;
  cashBook: string;
};

/** Đọc số liệu cho trang đối soát sao kê và hóa đơn. Không ghi DB. */
@Injectable()
export class ReconciliationFinanceWebDataService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly data: ReconciliationFinanceDataService,
  ) {}

  async collect(scope: FinanceWebScope): Promise<FinanceWebData> {
    const documents = documentPeriod({
      from: scope.dateFrom,
      to: scope.dateTo,
    });
    const range = [documents.from, documents.to];
    const limit = FINANCE_WEB_MAX_ROWS + 1;
    const sources = (
      await this.dataSource.query<SourceRow[]>(WEB_SOURCES_SQL, [
        scope.sourceType,
        ...range,
        scope.branchId,
        limit,
      ])
    ).map(toSource);
    this.assertSize(sources, 'dòng tiền');
    const ids = sources.map((s) => s.id);
    const [pairs, garage, partners, branches] = await Promise.all([
      this.data.pairs(ids),
      this.data.garagePairs(ids),
      this.data.partners(),
      this.data.branches(),
    ]);
    const rows = await this.dataSource.query<
      Omit<FinanceWebInvoice, 'elsewhere'>[]
    >(WEB_INVOICES_SQL, [pairs.map((p) => p.target_id), ...range, limit]);
    this.assertSize(rows, 'hóa đơn');
    const outside = new Map(
      (
        await this.dataSource.query<{ id: string; amount: number }[]>(
          WEB_ELSEWHERE_SQL,
          [rows.map((i) => i.id), ids],
        )
      ).map((r) => [r.id, r.amount]),
    );
    const invoices = rows.map((i) => ({
      ...i,
      elsewhere: outside.get(i.id) ?? 0,
    }));
    const links = pairs.map((p) => {
      const from = garage.get(reconLinkKey(p.source_id, p.target_id));
      return {
        sourceId: p.source_id,
        invoiceId: p.target_id,
        amount: p.amount,
        note: p.note,
        garage: from ? { caseId: from.caseId, caseCode: from.caseCode } : null,
      };
    });
    return {
      at: new Date().toISOString(),
      documents,
      sources,
      invoices,
      pairs: links,
      suggestions: buildFinanceSuggestions({ sources, invoices, pairs: links }),
      partners,
      branches,
    };
  }

  private assertSize(rows: unknown[], unit: string): void {
    if (rows.length > FINANCE_WEB_MAX_ROWS) {
      throw new BadRequestException(
        `Vượt ${FINANCE_WEB_MAX_ROWS} ${unit}, hãy chọn kỳ ngắn hơn`,
      );
    }
  }
}

function toSource(row: SourceRow): FinanceWebSource {
  const { correspondentAccount, bankAccount, cashBook, ...source } = row;
  return {
    ...source,
    account: bankAccount || cashBook,
    loan: isBankLoanCounterparty({
      description: row.description,
      correspondentName: row.counterparty,
      correspondentAccount,
    }),
  };
}

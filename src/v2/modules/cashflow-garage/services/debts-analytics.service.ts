import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import type { GarageDebtsAnalyticsResponse } from '../dto/garage-debts-analytics.types';
import type { DebtGroupBy } from '../helpers/debt-group.sql';
import { buildAnalyticsResponse } from '../helpers/garage-debts-analytics.mapper';
import { parseDebtDate } from '../helpers/garage-debt-date.helper';
import {
  ledgerMonthlyQuery,
  ledgerTopGroups,
  ledgerTotalsQuery,
  mergeMonthlyCash,
  mergeMonthlyDebts,
} from '../helpers/ledger-analytics.helper';
import { debtLedgerScope } from './debt-group-query.service';

export interface DebtsAnalyticsFilter {
  /** Chi nhánh ERP (không bắt buộc); không có thì mọi chi nhánh. */
  branchId?: string;
  dateFrom?: string;
  dateTo?: string;
  /** Cách gộp của hai bảng top; mặc định theo xe. */
  groupBy?: DebtGroupBy;
}

/**
 * Analytics công nợ garage v2, đọc sổ nợ `debts_garage` (không đọc `kgara_*`). Cùng điều kiện với danh
 * sách phải thu/phải trả nên tổng còn nợ khớp hai bảng. Bản cũ: `legacyKgaraDebtsAnalytics` (@deprecated).
 */
@Injectable()
export class DebtsAnalyticsService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async getAnalytics(
    input: DebtsAnalyticsFilter,
  ): Promise<GarageDebtsAnalyticsResponse> {
    const scope = debtLedgerScope({
      branchId: input.branchId,
      from: parseDebtDate(input.dateFrom, 'date_from'),
      to: parseDebtDate(input.dateTo, 'date_to'),
    });
    const groupBy = input.groupBy ?? 'vehicle';

    const [rec, pay, recMonths, payMonths, topRec, topPay] = await Promise.all([
      ledgerTotalsQuery(this.ds, 'RECEIVABLE', scope).getRawOne(),
      ledgerTotalsQuery(this.ds, 'PAYABLE', scope).getRawOne(),
      ledgerMonthlyQuery(this.ds, 'RECEIVABLE', scope).getRawMany(),
      ledgerMonthlyQuery(this.ds, 'PAYABLE', scope).getRawMany(),
      ledgerTopGroups(this.ds, 'RECEIVABLE', groupBy, scope),
      ledgerTopGroups(this.ds, 'PAYABLE', groupBy, scope),
    ]);

    const res = buildAnalyticsResponse(
      rec ?? {},
      pay ?? {},
      mergeMonthlyCash(recMonths, payMonths),
      [],
      [],
    );
    return {
      ...res,
      months: mergeMonthlyDebts(recMonths, payMonths),
      topReceivableCustomers: topRec,
      topPayableSuppliers: topPay,
    };
  }

  /** Khung thống kê V2 dùng cho chip tab công nợ (tổng hợp và các mốc tuổi nợ). */
  async getStats(branchId?: string) {
    const scope = debtLedgerScope({ branchId });
    const [rec, pay] = await Promise.all([
      ledgerTotalsQuery(this.ds, 'RECEIVABLE', scope).getRawOne(),
      ledgerTotalsQuery(this.ds, 'PAYABLE', scope).getRawOne(),
    ]);
    const res = buildAnalyticsResponse(rec ?? {}, pay ?? {}, [], [], []);
    const agingReceivable: Record<string, number> = {};
    const agingPayable: Record<string, number> = {};
    for (const [key, pair] of Object.entries(res.timeHorizons)) {
      agingReceivable[key] = pair.receivable;
      agingPayable[key] = pair.payable;
    }
    return {
      total: null,
      groups: { agingReceivable, agingPayable },
      metrics: { ...res.summary },
    };
  }
}

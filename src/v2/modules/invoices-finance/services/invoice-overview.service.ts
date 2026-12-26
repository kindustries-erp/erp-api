import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource } from 'typeorm';
import type { PeriodCompareDto } from '@/common/dto/period-compare.dto';
import { trailingMonths } from '@/common/utils/trailing-months.util';
import type {
  InvoiceOverviewFlowDto,
  InvoiceOverviewPartnerDto,
  InvoiceOverviewPartnersDto,
  InvoiceOverviewResponseDto,
  InvoiceOverviewTotalsDto,
} from '../dto/invoice-overview.dto';
import {
  INVOICE_OVERVIEW_MONTHS_SQL,
  INVOICE_OVERVIEW_PARTNERS_SQL,
  INVOICE_OVERVIEW_TOTALS_SQL,
} from '../helpers/invoice-overview.sql';

const TOP_PARTNERS = 5;

type Direction = 'IN' | 'OUT';
type FlowRow = InvoiceOverviewFlowDto & { direction: Direction };
type MonthRow = FlowRow & { month: string };
type PartnerRow = InvoiceOverviewPartnerDto & { direction: Direction };

const money = (value: unknown): number =>
  Math.round((Number(value) || 0) * 100) / 100;

function flowOf(rows: FlowRow[], direction: Direction): InvoiceOverviewFlowDto {
  const row = rows.find((r) => r.direction === direction);
  return {
    count: Number(row?.count) || 0,
    preVat: money(row?.preVat),
    vat: money(row?.vat),
    total: money(row?.total),
  };
}

const totalsOf = (rows: FlowRow[]): InvoiceOverviewTotalsDto => ({
  out: flowOf(rows, 'OUT'),
  in: flowOf(rows, 'IN'),
});

/** Tổng quan hóa đơn: số liệu kỳ, kỳ so sánh, 12 tháng gần nhất và đối tác lớn nhất. */
@Injectable()
export class InvoiceOverviewService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async overview(
    period: PeriodCompareDto,
    branchId?: string,
  ): Promise<InvoiceOverviewResponseDto> {
    const branch = branchId ?? null;
    const range = [period.date_from, period.date_to, branch];
    const months = trailingMonths(period.date_to);
    const hasCompare = !!period.compare_from && !!period.compare_to;

    const [totalRows, compareRows, monthRows, partnerRows] = await Promise.all([
      this.rows<FlowRow>(INVOICE_OVERVIEW_TOTALS_SQL, range),
      hasCompare
        ? this.rows<FlowRow>(INVOICE_OVERVIEW_TOTALS_SQL, [
            period.compare_from,
            period.compare_to,
            branch,
          ])
        : null,
      this.rows<MonthRow>(INVOICE_OVERVIEW_MONTHS_SQL, [
        `${months[0]}-01`,
        period.date_to,
        branch,
      ]),
      this.rows<PartnerRow>(INVOICE_OVERVIEW_PARTNERS_SQL, [
        ...range,
        TOP_PARTNERS,
      ]),
    ]);

    const totals = totalsOf(totalRows);
    return {
      totals,
      compare: compareRows ? totalsOf(compareRows) : null,
      months: months.map((month) => ({
        month,
        ...totalsOf(monthRows.filter((r) => r.month === month)),
      })),
      customers: this.partners(partnerRows, 'OUT', totals.out.preVat),
      suppliers: this.partners(partnerRows, 'IN', totals.in.preVat),
    };
  }

  private partners(
    rows: PartnerRow[],
    direction: Direction,
    total: number,
  ): InvoiceOverviewPartnersDto {
    const items = rows
      .filter((r) => r.direction === direction)
      .map(({ taxCode, name, count, amount }) => ({
        taxCode,
        name,
        count: Number(count),
        amount: money(amount),
      }));
    return {
      items,
      others: money(total - items.reduce((sum, r) => sum + r.amount, 0)),
    };
  }

  private rows<T>(sql: string, params: unknown[]): Promise<T[]> {
    return this.dataSource.query(sql, params);
  }
}

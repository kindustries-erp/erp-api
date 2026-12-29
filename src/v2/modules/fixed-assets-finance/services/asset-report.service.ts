import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type {
  AssetExpenseRowDto,
  AssetReportResponseDto,
} from '../dto/asset-report-response.dto';
import {
  type LedgerRow,
  type ReportFlowRow,
  toLedgerCheck,
  toReportRows,
} from '../engines/asset-report.engine';
import { lastDayOf } from '../engines/period.engine';
import {
  ASSET_EXPENSE_SQL,
  ASSET_LEDGER_SQL,
  ASSET_REPORT_SQL,
} from '../helpers/asset-report.sql';

/** Bảng tăng giảm, chi phí theo tháng và so với sổ cái; xem tổng hoặc một chi nhánh. */
@Injectable()
export class AssetReportService {
  constructor(private readonly dataSource: DataSource) {}

  async report(
    from: string,
    to: string,
    branchId?: string,
  ): Promise<AssetReportResponseDto> {
    if (from > to)
      throw new BadRequestException('Từ tháng phải trước tới tháng');
    const start = `${from}-01`;
    const end = lastDayOf(`${to}-01`);
    const branch = branchId ?? null;
    const [flows, ledger, expenses, branches] = await Promise.all([
      this.dataSource.query<ReportFlowRow[]>(ASSET_REPORT_SQL, [
        start,
        end,
        branch,
      ]),
      this.dataSource.query<LedgerRow[]>(ASSET_LEDGER_SQL, [end, branch]),
      this.dataSource.query<Omit<AssetExpenseRowDto, 'branchName'>[]>(
        ASSET_EXPENSE_SQL,
        [start, `${to}-01`, branch],
      ),
      this.dataSource.query<{ id: string; name: string }[]>(
        'SELECT id, name FROM branches_management',
      ),
    ]);
    const names = new Map(branches.map((b) => [b.id, b.name]));
    const rows = toReportRows(flows, names);
    return {
      from,
      to,
      rows,
      expenses: expenses.map((e) => ({
        ...e,
        branchName: names.get(e.branchId) ?? null,
      })),
      ledger: toLedgerCheck(rows, ledger, names),
    };
  }
}

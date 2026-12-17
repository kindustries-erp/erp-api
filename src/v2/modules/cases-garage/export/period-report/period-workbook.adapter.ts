import { resolveBucketUnit } from './period-bucket.helper';
import type {
  GaragePeriodReportData,
  PeriodDataSection,
  PreviousPeriodData,
} from './period-report-data.types';
import type { LedgerVoucherRow } from './ledger-classifier';
import { formatDebtExportDate } from './debt-format.helper';
import type { PnlMonthRow } from './pnl-month.helper';
import {
  groupPnlPeriods,
  periodWindowSize,
  resolvePnlPeriod,
} from './pnl-period.helper';
import type {
  PeriodDebtGroupSection,
  PeriodMonthRef,
  PeriodPnlMonthRow,
  PeriodPrevious,
  PeriodReportSectionKey,
  PeriodVoucherRow,
} from '../../dto/period-report.types';

/** Đổi số liệu báo cáo kỳ của V2 sang đầu vào của bộ dựng sheet Tổng quan, Lợi nhuận và Thu chi. */

/** Cửa sổ lãi lỗ theo kỳ báo cáo: tháng cuối, số tháng một kỳ, số tháng cần tải. */
export interface PnlWindow {
  end: PeriodMonthRef;
  size: number;
  months: number;
}

/** Kỳ lãi lỗ (tháng, quý trọn, nhiều tháng) và số tháng cần tải, cùng luật V1 đang dùng. */
export function resolvePnlWindow(
  from: string | undefined,
  to: string | undefined,
  today: Date = new Date(),
): PnlWindow {
  const period = resolvePnlPeriod(from, to, today);
  return {
    end: period.end,
    size: period.size,
    months: periodWindowSize(period.size),
  };
}

export interface PeriodWorkbookInput {
  sections: readonly PeriodReportSectionKey[];
  from?: string;
  to?: string;
  asOfDate: Date;
  branchLabel?: string;
  pnlMonths: PeriodPnlMonthRow[];
  pnlPeriodSize: number;
  vouchers: PeriodVoucherRow[];
  customerRows: GaragePeriodReportData['customerRows'];
  supplierRows: GaragePeriodReportData['supplierRows'];
  customerSections: PeriodDebtGroupSection[];
  openCustomerRows: GaragePeriodReportData['openCustomerRows'];
  openSupplierRows: GaragePeriodReportData['openSupplierRows'];
  previous?: PeriodPrevious;
}

const toLedgerRows = (rows: PeriodVoucherRow[]) =>
  rows as unknown as LedgerVoucherRow[];

function toPrevious(p?: PeriodPrevious): PreviousPeriodData | undefined {
  if (!p) return undefined;
  return {
    vouchers: toLedgerRows(p.vouchers),
    customerRows: p.customerRows,
    supplierRows: p.supplierRows,
  };
}

/** Ngày hoàn thành của phiếu trong sheet theo định dạng ngày hiển thị. */
export function toPeriodReportData(
  input: PeriodWorkbookInput,
): GaragePeriodReportData {
  return {
    from: input.from,
    to: input.to,
    reportSections: input.sections.filter(
      (s): s is PeriodDataSection => s !== 'casePnl' && s !== 'debts',
    ),
    bucketUnit: resolveBucketUnit(input.from, input.to),
    asOfDate: input.asOfDate,
    branchLabel: input.branchLabel,
    pnlMonths: groupPnlPeriods(
      input.pnlMonths as PnlMonthRow[],
      input.pnlPeriodSize,
    ),
    pnlPeriodSize: input.pnlPeriodSize,
    vouchers: toLedgerRows(input.vouchers),
    customerRows: input.customerRows,
    supplierRows: input.supplierRows,
    customerSections: input.customerSections.map((s) => ({
      ...s,
      cases: s.cases.map((c) => ({
        ...c,
        completedDate: formatDebtExportDate(c.completedDate),
      })),
    })),
    openCustomerRows: input.openCustomerRows,
    openSupplierRows: input.openSupplierRows,
    previousPeriod: toPrevious(input.previous),
  };
}

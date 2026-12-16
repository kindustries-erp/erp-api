import { resolveBucketUnit } from '@/kgara-api-core/helpers/garage-period-bucket.helper';
import { buildGaragePeriodReport } from '@/kgara-api-core/helpers/garage-period-report.helper';
import type {
  GaragePeriodReportData,
  PreviousPeriodData,
} from '@/kgara-api-core/helpers/garage-period-report.types';
import type { LedgerVoucherRow } from '@/kgara-api-core/helpers/garage-ledger-classifier';
import { formatDebtExportDate } from '@/kgara-api-core/helpers/garage-debts-export.helper';
import type { PnlMonthRow } from '@/kgara-api-core/helpers/garage-pnl-month.helper';
import {
  groupPnlPeriods,
  periodWindowSize,
  resolvePnlPeriod,
} from '@/kgara-api-core/helpers/garage-pnl-period.helper';
import type {
  PeriodDebtGroupSection,
  PeriodMonthRef,
  PeriodPnlMonthRow,
  PeriodPrevious,
  PeriodReportSectionKey,
  PeriodVoucherRow,
} from '../dto/period-report.types';

/**
 * Cổng tạm sang bộ dựng file Excel báo cáo kỳ của V1 (`buildGaragePeriodReport`): V2 đưa số liệu
 * của mình vào để sheet, cột và biểu đồ giống hệt V1 (anh chốt 2026-12-01, cách a). Gỡ khi bộ dựng
 * file chuyển sang V2.
 */

/** Cửa sổ lãi lỗ theo kỳ báo cáo: tháng cuối, số tháng một kỳ, số tháng cần tải. */
export interface PnlWindow {
  end: PeriodMonthRef;
  size: number;
  months: number;
}

/** Kỳ lãi lỗ (tháng, quý trọn, nhiều tháng) và số tháng cần tải, cùng luật V1. */
export function resolveLegacyPnlWindow(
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

/** Đổi dữ liệu V2 sang đầu vào của V1. Ngày hoàn thành của phiếu theo định dạng ngày của V1. */
export function toLegacyPeriodReportData(
  input: PeriodWorkbookInput,
): GaragePeriodReportData {
  return {
    from: input.from,
    to: input.to,
    reportSections: input.sections.filter(
      (s): s is NonNullable<GaragePeriodReportData['reportSections']>[number] =>
        s !== 'casePnl' && s !== 'debts',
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

/** Dựng file Excel báo cáo kỳ bằng bộ dựng của V1. */
export function buildLegacyPeriodWorkbook(
  input: PeriodWorkbookInput,
): Promise<Buffer> {
  return buildGaragePeriodReport(toLegacyPeriodReportData(input));
}

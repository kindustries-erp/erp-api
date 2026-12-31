import type { PeriodCasePnlRow } from '@/v2/modules/cases-garage/dto/period-report.types';

import type {
  WorkAccess,
  WorkCase,
  WorkDebt,
  WorkRow,
  WorkSnapshot,
} from './reconciliation-garage-work.types';
import type { WorkCaseFlags } from '../services/reconciliation-garage-sources.service';
import type { ReconciliationGarageCaseInfo } from './reconciliation-garage.types';

/** Mã phiếu ghi trong file: hai tài khoản KGara trùng mã thì thêm tên tài khoản. */
function fileCodes(cases: ReconciliationGarageCaseInfo[]): Map<string, string> {
  const count = new Map<string, number>();
  for (const { code } of cases) count.set(code, (count.get(code) ?? 0) + 1);
  return new Map(
    cases.map((c) => [
      c.id,
      count.get(c.code)! > 1 ? `${c.code} [${c.accountKey}]` : c.code,
    ]),
  );
}

/** Một cột tuổi nợ: số ngày lớn hơn giữa phải thu và phải trả còn nợ; hết nợ thì trống. */
function agingDays(pnl: PeriodCasePnlRow | undefined): number | null {
  const open = [
    (pnl?.receivableBalance ?? 0) > 0 ? (pnl?.recMaxAgingDays ?? 0) : null,
    (pnl?.payableBalance ?? 0) > 0 ? (pnl?.payMaxAgingDays ?? 0) : null,
  ].filter((n): n is number => n !== null);
  return open.length ? Math.max(...open) : null;
}

/** Ghép thông tin phiếu, báo cáo lãi lỗ và cờ xuất hóa đơn thành dòng của sheet Thông tin phiếu. */
export function buildWorkCases(
  cases: ReconciliationGarageCaseInfo[],
  pnl: Map<string, PeriodCasePnlRow>,
  flags: Map<string, WorkCaseFlags>,
): WorkCase[] {
  const codes = fileCodes(cases);
  return cases.map((c) => {
    const row = pnl.get(c.id);
    const flag = flags.get(c.id);
    // Phiếu chưa hoàn thành hoặc đã hủy chưa có doanh thu: lấy theo dòng báo giá.
    const split = row?.revenue
      ? { service: row.serviceRevenue, parts: row.partsRevenue }
      : flag;
    return {
      id: c.id,
      code: codes.get(c.id)!,
      plate: row?.licensePlate || c.plate,
      customer: row?.customerName || c.customer,
      insurer: flag?.insurer ?? '',
      chassis: row?.chassisNumber ?? '',
      model: [row?.vehicleBrandName, row?.vehicleModelName]
        .filter(Boolean)
        .join(' '),
      classification: row?.classification ?? '',
      caseDate: c.caseDate,
      completedDate: row?.completedDate?.slice(0, 10) || null,
      status: c.status,
      issuesInvoice: flag?.issuesInvoice ?? false,
      agingDays: agingDays(row),
      service: split?.service ?? 0,
      parts: split?.parts ?? 0,
      vat: row?.vatAmount ?? 0,
      total: c.caseTotal,
      cost: row?.cost ?? 0,
      branch: row?.branchName ?? '',
    };
  });
}

/** Hàng đã ghi ra file; khóa dòng là số thứ tự hàng, trùng cột ẩn "Khóa dòng". */
export function buildWorkSnapshot(
  cases: WorkCase[],
  rows: WorkRow[],
  debts: WorkDebt[],
  access: WorkAccess,
): WorkSnapshot {
  return {
    rows: rows.map(
      ({ voucherShare: _cash, invoiceShare: _doc, ...row }, i) => ({
        ...row,
        key: i + 1,
      }),
    ),
    debts,
    caseCodes: Object.fromEntries(cases.map((c) => [c.code, c.id])),
    access,
  };
}

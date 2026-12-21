import type { PeriodCasePnlRow } from '@/v2/modules/cases-garage/dto/period-report.types';

import { buildReconciliationGarageCaseRow } from './reconciliation-garage-case-row.helper';
import { RECONCILIATION_GARAGE_BLANK_PER_CASE } from './reconciliation-garage-columns';
import type { ReconciliationGarageSheetRow } from './reconciliation-garage-columns';
import {
  RECONCILIATION_GARAGE_PAYER_LABELS,
  RECONCILIATION_GARAGE_TYPE_LABELS,
  statusLabel,
} from './reconciliation-garage-labels';
import type {
  ReconciliationGarageCaseInfo,
  ReconciliationGarageExportSnapshot,
  ReconciliationGarageTexts,
  ReconciliationGarageVoucherRow,
} from './reconciliation-garage.types';

export const squashText = (value: string | number | null | undefined) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();

const money = (n: number) => Math.round(Number(n) * 100) / 100;

/** Ô điền của một phiếu có sẵn, đúng như ghi ra file. */
export function voucherTexts(
  v: ReconciliationGarageVoucherRow,
): ReconciliationGarageTexts {
  return {
    type: RECONCILIATION_GARAGE_TYPE_LABELS[v.voucherType],
    date: v.transDate,
    payer:
      v.voucherType === 'RECEIPT' && v.payerType
        ? RECONCILIATION_GARAGE_PAYER_LABELS[v.payerType]
        : '',
    partner: squashText(v.partnerName),
    amount: money(v.amount),
    method: squashText(v.paymentMethod),
    managementCode: squashText(v.managementCode),
    content: squashText(v.paymentContent),
    status: statusLabel(v.status),
    note: squashText(v.note),
  };
}

/**
 * Ảnh chụp + dòng file: mỗi PDV gồm dòng PDV (cột "Chi tiết trong kỳ", chỉ để xem), các phiếu đang có
 * (một dòng một phiếu, ô điền là giá trị hiện tại) rồi vài dòng trống để điền khoản mới.
 * Khóa dòng nối dòng phiếu với ảnh chụp; dòng PDV không vào ảnh chụp.
 */
export function buildReconciliationGarageSnapshot(input: {
  cases: ReconciliationGarageCaseInfo[];
  vouchers: ReconciliationGarageVoucherRow[];
  pnl?: Map<string, PeriodCasePnlRow>;
  invoiceLabels?: Map<string, string>;
}): {
  snapshot: ReconciliationGarageExportSnapshot;
  sheet: ReconciliationGarageSheetRow[];
} {
  const snapshot: ReconciliationGarageExportSnapshot = { rows: [], cases: {} };
  const sheet: ReconciliationGarageSheetRow[] = [];
  input.cases.forEach((c, index) => {
    snapshot.cases[c.id] = c;
    sheet.push(
      buildReconciliationGarageCaseRow({
        stt: index + 1,
        info: c,
        pnl: input.pnl?.get(c.id),
        invoices: input.invoiceLabels?.get(c.id),
      }),
    );
    const locked: ReconciliationGarageSheetRow = { caseCode: c.code };
    const vouchers = input.vouchers
      .filter((v) => v.caseId === c.id)
      .sort(
        (a, b) =>
          a.transDate.localeCompare(b.transDate) ||
          a.voucherCode.localeCompare(b.voucherCode),
      );
    for (const v of vouchers) {
      const key = snapshot.rows.length + 1;
      const texts = voucherTexts(v);
      snapshot.rows.push({
        key,
        caseId: c.id,
        voucherId: v.voucherId,
        voucherCode: v.voucherCode,
        texts,
      });
      sheet.push({
        ...locked,
        voucherCode: v.voucherCode,
        ...texts,
        rowKey: key,
      });
    }
    for (let i = 0; i < RECONCILIATION_GARAGE_BLANK_PER_CASE; i++) {
      const key = snapshot.rows.length + 1;
      snapshot.rows.push({
        key,
        caseId: c.id,
        voucherId: null,
        voucherCode: null,
        texts: null,
      });
      sheet.push({ ...locked, voucherCode: '', rowKey: key });
    }
  });
  return { snapshot, sheet };
}

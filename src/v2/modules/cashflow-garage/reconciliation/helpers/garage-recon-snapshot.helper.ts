import type { PeriodCasePnlRow } from '@/v2/modules/cases-garage/dto/period-report.types';

import { buildGarageReconCaseRow } from './garage-recon-case-row.helper';
import { GARAGE_RECON_BLANK_PER_CASE } from './garage-recon-columns';
import type { GarageReconSheetRow } from './garage-recon-columns';
import {
  GARAGE_RECON_PAYER_LABELS,
  GARAGE_RECON_TYPE_LABELS,
  statusLabel,
} from './garage-recon-labels';
import type {
  GarageReconCaseInfo,
  GarageReconExportSnapshot,
  GarageReconTexts,
  GarageReconVoucherRow,
} from './garage-recon.types';

export const squashText = (value: string | number | null | undefined) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();

const money = (n: number) => Math.round(Number(n) * 100) / 100;

/** Ô điền của một phiếu có sẵn, đúng như ghi ra file. */
export function voucherTexts(v: GarageReconVoucherRow): GarageReconTexts {
  return {
    type: GARAGE_RECON_TYPE_LABELS[v.voucherType],
    date: v.transDate,
    payer:
      v.voucherType === 'RECEIPT' && v.payerType
        ? GARAGE_RECON_PAYER_LABELS[v.payerType]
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
export function buildGarageReconSnapshot(input: {
  cases: GarageReconCaseInfo[];
  vouchers: GarageReconVoucherRow[];
  pnl?: Map<string, PeriodCasePnlRow>;
  invoiceLabels?: Map<string, string>;
}): { snapshot: GarageReconExportSnapshot; sheet: GarageReconSheetRow[] } {
  const snapshot: GarageReconExportSnapshot = { rows: [], cases: {} };
  const sheet: GarageReconSheetRow[] = [];
  input.cases.forEach((c, index) => {
    snapshot.cases[c.id] = c;
    sheet.push(
      buildGarageReconCaseRow({
        stt: index + 1,
        info: c,
        pnl: input.pnl?.get(c.id),
        invoices: input.invoiceLabels?.get(c.id),
      }),
    );
    const locked: GarageReconSheetRow = { caseCode: c.code };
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
    for (let i = 0; i < GARAGE_RECON_BLANK_PER_CASE; i++) {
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

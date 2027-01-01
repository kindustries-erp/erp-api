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

/** Ô điền của một phiếu có sẵn, dạng nhãn. */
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

/** Ảnh chụp các phiếu đang có, để lúc ghi biết phiếu nào đã thêm, sửa hoặc mất. */
export function buildReconciliationGarageSnapshot(
  cases: ReconciliationGarageCaseInfo[],
  vouchers: ReconciliationGarageVoucherRow[],
): ReconciliationGarageExportSnapshot {
  return {
    cases: Object.fromEntries(cases.map((c) => [c.id, c])),
    rows: vouchers.map((v, i) => ({
      key: i + 1,
      caseId: v.caseId,
      voucherId: v.voucherId,
      voucherCode: v.voucherCode,
      texts: voucherTexts(v),
    })),
  };
}

import type { PeriodCasePnlRow } from '@/v2/modules/cases-garage/dto/period-report.types';

import {
  GARAGE_RECON_CASE_ROW_PREFIX,
  GARAGE_RECON_PNL_KEYS,
  type GarageReconSheetRow,
} from './garage-recon-columns';
import type {
  GarageReconCaseInfo,
  GarageReconInvoiceLinkRow,
} from './garage-recon.types';

/** Ký hiệu-số các hóa đơn đã gắn của mỗi PDV, nối bằng dấu phẩy. */
export function garageReconInvoiceLabels(
  links: GarageReconInvoiceLinkRow[],
): Map<string, string> {
  const byCase = new Map<string, string[]>();
  for (const l of links) {
    const label = [l.serialNo, l.invoiceNo].filter(Boolean).join('-');
    if (!label) continue;
    byCase.set(l.caseId, [...(byCase.get(l.caseId) ?? []), label]);
  }
  return new Map([...byCase].map(([id, list]) => [id, list.join(', ')]));
}

/**
 * Dòng PDV của sheet Đối chiếu: số liệu thô của cột "Chi tiết trong kỳ" (ngày ISO, số chưa định dạng);
 * workbook ghi công thức và định dạng như báo cáo kỳ. PDV không có dòng PnL thì chỉ có mã, biển số, khách hàng.
 */
export function buildGarageReconCaseRow(input: {
  stt: number;
  info: GarageReconCaseInfo;
  pnl?: PeriodCasePnlRow;
  invoices?: string;
}): GarageReconSheetRow {
  const { stt, info, pnl } = input;
  const row: GarageReconSheetRow = {};
  for (const key of GARAGE_RECON_PNL_KEYS) {
    const value = (pnl as unknown as Record<string, unknown> | undefined)?.[
      key
    ];
    if (typeof value === 'number' || typeof value === 'string') {
      row[key] = value;
    }
  }
  return {
    ...row,
    stt,
    caseCode: info.code,
    licensePlate: pnl?.licensePlate || info.plate,
    customerName: pnl?.customerName || info.customer,
    linkedInvoices: input.invoices ?? '',
    rowKey: `${GARAGE_RECON_CASE_ROW_PREFIX}${info.id}`,
  };
}

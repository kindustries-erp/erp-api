import type { PeriodCasePnlRow } from '@/v2/modules/cases-garage/dto/period-report.types';
import { formatDebtExportDate } from '@/v2/modules/cases-garage/export/period-report/debt-format.helper';

import {
  GARAGE_RECON_CASE_ROW_PREFIX,
  GARAGE_RECON_SHEET_COLUMNS,
  type GarageReconSheetRow,
} from './garage-recon-columns';
import type {
  GarageReconCaseInfo,
  GarageReconInvoiceLinkRow,
} from './garage-recon.types';

const VIEW_KEYS = GARAGE_RECON_SHEET_COLUMNS.filter((c) => c.view).map(
  (c) => c.key,
);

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
 * Dòng PDV của sheet Đối chiếu: đủ cột "Chi tiết trong kỳ" như báo cáo garage (giá trị, không công thức).
 * PDV không có dòng PnL (đã xóa bên KGara) thì chỉ điền mã, biển số, khách hàng.
 */
export function buildGarageReconCaseRow(input: {
  stt: number;
  info: GarageReconCaseInfo;
  pnl?: PeriodCasePnlRow;
  invoices?: string;
}): GarageReconSheetRow {
  const { stt, info, pnl } = input;
  const row: GarageReconSheetRow = {};
  for (const key of VIEW_KEYS) {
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
    customerGroup: pnl?.customerGroup || '—',
    completedDate: formatDebtExportDate(pnl?.completedDate) || '',
    linkedInvoices: input.invoices ?? '',
    rowKey: `${GARAGE_RECON_CASE_ROW_PREFIX}${info.id}`,
  };
}

import type { DebtGroupRow } from '../dto/debt-group-row.dto';
import type { DebtDirection, DebtGroupBy } from '../helpers/debt-group.sql';
import type { DebtInvoiceCoverageStatus } from '../helpers/debt-invoice-coverage.sql';

type Cell = string | number | null;

export interface DebtExportColumn {
  header: string;
  width: number;
  money?: boolean;
  value: (row: DebtGroupRow, index: number) => Cell;
}

const GROUP_HEADER: Record<DebtGroupBy, string> = {
  vehicle: 'Biển số',
  customer: 'Khách hàng',
  party: 'Đối tượng',
  month: 'Tháng',
};

const INVOICE_STATUS_TEXT: Record<DebtInvoiceCoverageStatus, string> = {
  REVIEW: 'Cần kiểm tra',
  NOT_REQUIRED: 'Không cần hóa đơn',
  FULL: 'Đủ',
  PARTIAL: 'Thiếu',
  LINKED: 'Đã gắn, chưa cấn',
  NONE: 'Chưa có',
};

/** `2026-08` thành `08/2026`. */
const monthText = (key: string) => key.split('-').reverse().join('/');

const money = (
  header: string,
  pick: (r: DebtGroupRow) => number,
  width = 16,
): DebtExportColumn => ({ header, width, money: true, value: pick });

/** Cột hóa đơn, chỉ có khi người xuất được xem hóa đơn. */
const INVOICE_COLUMNS: DebtExportColumn[] = [
  money('Cần hóa đơn', (r) => r.invoiceRequired ?? 0),
  money('Đã có hóa đơn', (r) => r.invoicedAmount ?? 0),
  money('Còn thiếu hóa đơn', (r) => r.invoiceMissing ?? 0),
  {
    header: 'Tình trạng hóa đơn',
    width: 18,
    value: (r) => (r.invoiceStatus ? INVOICE_STATUS_TEXT[r.invoiceStatus] : ''),
  },
];

/** Cột Excel theo chiều và cách gộp. Cột tiền có dòng tổng SUM. */
export function debtExportColumns(
  direction: DebtDirection,
  groupBy: DebtGroupBy,
  withInvoices = false,
): DebtExportColumn[] {
  const receivable = direction === 'RECEIVABLE';
  const label: DebtExportColumn = {
    header: GROUP_HEADER[groupBy],
    width: 22,
    value: (r) =>
      groupBy === 'month' ? monthText(r.groupKey) : r.groupLabel || r.groupKey,
  };
  const caseCount: DebtExportColumn = {
    header: 'Số phiếu',
    width: 9,
    value: (r) => r.caseCount,
  };
  // Một tháng gồm nhiều xe, nhiều khách: không ghi các cột mô tả.
  const context: DebtExportColumn[] = [
    ...(groupBy === 'vehicle'
      ? []
      : [
          {
            header: 'Biển số',
            width: 24,
            value: (r: DebtGroupRow) => r.licensePlates.join(', '),
          },
        ]),
    ...(groupBy === 'customer'
      ? []
      : [
          {
            header: 'Khách hàng',
            width: 28,
            value: (r: DebtGroupRow) => r.customerNames,
          },
        ]),
    { header: 'Đối tượng', width: 28, value: (r) => r.partyNames },
    { header: 'Tài khoản', width: 10, value: (r) => r.accountKey },
  ];
  const paidWord = receivable ? 'đã thu' : 'đã trả';
  const party = (
    name: string,
    pick: (r: DebtGroupRow) => [number, number, number],
  ) => [
    money(`${name} tổng`, (r) => pick(r)[0]),
    money(`${name} ${paidWord}`, (r) => pick(r)[1]),
    money(`${name} còn lại`, (r) => pick(r)[2]),
  ];
  const parts = receivable
    ? [
        ...party('Khách', (r) => [
          r.customerTotal,
          r.customerPaid,
          r.customerBalance,
        ]),
        ...party('Bảo hiểm', (r) => [
          r.insurerTotal,
          r.insurerPaid,
          r.insurerBalance,
        ]),
      ]
    : [
        ...party('NCC', (r) => [
          r.supplierTotal,
          r.supplierPaid,
          r.supplierBalance,
        ]),
        ...party('Hoa hồng', (r) => [
          r.commissionTotal,
          r.commissionPaid,
          r.commissionBalance,
        ]),
      ];
  return [
    { header: 'STT', width: 6, value: (_r, i) => i + 1 },
    label,
    ...(groupBy === 'month' ? [] : context),
    caseCount,
    money(receivable ? 'Tổng phải thu' : 'Tổng phải trả', (r) => r.totalAmount),
    money(receivable ? 'Đã thu' : 'Đã trả', (r) => r.paidAmount),
    money(receivable ? 'Còn phải thu' : 'Còn phải trả', (r) => r.balanceAmount),
    ...(withInvoices ? INVOICE_COLUMNS : []),
    ...parts,
    money('0–30 ngày', (r) => r.aging0_30, 14),
    money('31–60 ngày', (r) => r.aging31_60, 14),
    money('61–90 ngày', (r) => r.aging61_90, 14),
    money('> 90 ngày', (r) => r.agingOver90, 14),
    { header: 'Tuổi nợ lớn nhất', width: 10, value: (r) => r.maxAgingDays },
    { header: 'Ngày gần nhất', width: 12, value: (r) => r.latestDate ?? '' },
  ];
}

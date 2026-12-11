import type { DebtGroupRow } from '../dto/debt-group-row.dto';
import type { DebtDirection, DebtGroupBy } from '../helpers/debt-group.sql';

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
};

const money = (
  header: string,
  pick: (r: DebtGroupRow) => number,
  width = 16,
): DebtExportColumn => ({ header, width, money: true, value: pick });

/** Cột Excel theo chiều và cách gộp. Cột tiền có dòng tổng SUM. */
export function debtExportColumns(
  direction: DebtDirection,
  groupBy: DebtGroupBy,
): DebtExportColumn[] {
  const receivable = direction === 'RECEIVABLE';
  const label: DebtExportColumn = {
    header: GROUP_HEADER[groupBy],
    width: 22,
    value: (r) => r.groupLabel || r.groupKey,
  };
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
    { header: 'Số phiếu', width: 9, value: (r) => r.caseCount },
  ];
  const parts = receivable
    ? [
        money('Phần khách', (r) => r.customerBalance),
        money('Phần bảo hiểm', (r) => r.insurerBalance),
      ]
    : [
        money('Phần NCC', (r) => r.supplierBalance),
        money('Phần hoa hồng', (r) => r.commissionBalance),
      ];
  return [
    { header: 'STT', width: 6, value: (_r, i) => i + 1 },
    label,
    ...context,
    money(receivable ? 'Phát sinh' : 'Chi phí', (r) => r.totalAmount),
    money(receivable ? 'Đã thu' : 'Đã trả', (r) => r.paidAmount),
    money(receivable ? 'Còn phải thu' : 'Còn phải trả', (r) => r.balanceAmount),
    ...parts,
    money('0–30 ngày', (r) => r.aging0_30, 14),
    money('31–60 ngày', (r) => r.aging31_60, 14),
    money('61–90 ngày', (r) => r.aging61_90, 14),
    money('> 90 ngày', (r) => r.agingOver90, 14),
    { header: 'Tuổi nợ lớn nhất', width: 10, value: (r) => r.maxAgingDays },
    { header: 'Ngày gần nhất', width: 12, value: (r) => r.latestDate ?? '' },
  ];
}

import { isCountedTaxStatus } from '@/v2/core/data/invoices/helpers/invoice-tax-status.helper';
import { DebtAgingEngine } from '@/v2/core/flows/debts';

import type {
  InvoicePartnerDebtResponseDto,
  PartnerDebtAgingDto,
  PartnerDebtMonthDto,
} from '../dto/invoice-partner-debt.dto';

export interface PartnerDebtInvoice {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  total: number;
  status: number | null;
  /** Tổng có dấu của các hóa đơn điều chỉnh đã ghép vào hóa đơn này. */
  adjustment: number;
  /** Chính hóa đơn này là hóa đơn điều chỉnh, đã tính vào hóa đơn gốc. */
  linked: boolean;
}

/** Tiền đã cấn vào một hóa đơn, gom theo tháng của dòng tiền. */
export interface PartnerDebtCash {
  invoiceId: string;
  /** YYYY-MM */
  month: string;
  amount: number;
}

const BUCKET_FIELD: Record<string, keyof PartnerDebtAgingDto> = {
  '0-30': 'aging0_30',
  '31-60': 'aging31_60',
  '61-90': 'aging61_90',
  '>90': 'agingOver90',
};

const cents = (value: number): number => Math.round(value * 100);
const money = (value: number): number => value / 100;

const rateOf = (paid: number, total: number): number | undefined =>
  total > 0 ? Math.round((paid / total) * 1000) / 10 : undefined;

const nextMonth = (month: string): string => {
  const [year, index] = month.split('-').map(Number);
  return index === 12
    ? `${year + 1}-01`
    : `${year}-${String(index + 1).padStart(2, '0')}`;
};

/** Các tháng liền nhau từ tháng đầu đến tháng cuối, kể cả tháng không phát sinh. */
function monthRange(months: string[]): string[] {
  if (!months.length) return [];
  const sorted = [...months].sort();
  const range = [sorted[0]];
  while (range[range.length - 1] < sorted[sorted.length - 1])
    range.push(nextMonth(range[range.length - 1]));
  return range;
}

/**
 * Công nợ của một đối tác, một chiều. Hóa đơn bị thay thế/hủy không tính.
 * Luôn đúng: còn lại = bốn nhóm tuổi nợ + giảm trừ chưa ghép
 *          = phải thu − đã thu + thu vượt − phần bù lệch vế.
 */
export function buildPartnerDebt(
  invoices: PartnerDebtInvoice[],
  cash: PartnerDebtCash[],
  asOf: string,
): InvoicePartnerDebtResponseDto {
  const paidByInvoice = new Map<string, number>();
  for (const row of cash) {
    paidByInvoice.set(
      row.invoiceId,
      (paidByInvoice.get(row.invoiceId) ?? 0) + cents(row.amount),
    );
  }

  const counted = new Set<string>();
  const aging = { aging0_30: 0, aging31_60: 0, aging61_90: 0, agingOver90: 0 };
  const reduction = { count: 0, amount: 0 };
  const over = { count: 0, amount: 0 };
  const inactive = { count: 0, amount: 0 };
  const monthly = new Map<
    string,
    { invoiced: number; collected: number; cohortPaid: number }
  >();
  const monthOf = (month: string) => {
    const entry = monthly.get(month) ?? {
      invoiced: 0,
      collected: 0,
      cohortPaid: 0,
    };
    monthly.set(month, entry);
    return entry;
  };
  let invoiced = 0;
  let collected = 0;
  let remaining = 0;
  let offsetImbalance = 0;

  for (const invoice of invoices) {
    const paid = paidByInvoice.get(invoice.id) ?? 0;
    if (!isCountedTaxStatus(invoice.status)) {
      if (paid) {
        inactive.count += 1;
        inactive.amount += paid;
      }
      continue;
    }
    counted.add(invoice.id);
    const total = cents(invoice.total);
    const offset = invoice.linked ? total : -cents(invoice.adjustment);
    const open = total - paid - offset;
    // Hóa đơn giảm: chỉ còn phần giảm chưa dùng. Hóa đơn thường: thu dư không thành nợ âm.
    const left = total < 0 ? Math.min(0, open) : Math.max(0, open);
    const month = monthOf(invoice.date.slice(0, 7));
    month.invoiced += total;
    month.cohortPaid += paid;
    invoiced += total;
    collected += paid;
    remaining += left;
    offsetImbalance += offset;
    if (left !== open) {
      over.count += 1;
      over.amount += left - open;
    }
    if (left < 0) {
      reduction.count += 1;
      reduction.amount += left;
    } else if (left > 0) {
      const days = DebtAgingEngine.daysOutstanding(
        invoice.date,
        new Date(`${asOf}T00:00:00`),
      );
      aging[BUCKET_FIELD[DebtAgingEngine.bucketOf(days ?? 0)]] += left;
    }
  }

  for (const row of cash) {
    if (counted.has(row.invoiceId))
      monthOf(row.month).collected += cents(row.amount);
  }

  let balance = 0;
  const months: PartnerDebtMonthDto[] = monthRange([...monthly.keys()]).map(
    (key) => {
      const entry = monthOf(key);
      balance += entry.invoiced - entry.collected;
      return {
        month: key,
        invoiced: money(entry.invoiced),
        collected: money(entry.collected),
        balance: money(balance),
        collectionRate: rateOf(entry.cohortPaid, entry.invoiced),
      };
    },
  );

  return {
    asOf,
    totals: {
      invoiceCount: counted.size,
      invoiced: money(invoiced),
      collected: money(collected),
      remaining: money(remaining),
      collectionRate: rateOf(collected, invoiced),
    },
    aging: {
      aging0_30: money(aging.aging0_30),
      aging31_60: money(aging.aging31_60),
      aging61_90: money(aging.aging61_90),
      agingOver90: money(aging.agingOver90),
    },
    notes: {
      unmatchedReduction: { ...reduction, amount: money(reduction.amount) },
      overCollected: { ...over, amount: money(over.amount) },
      inactiveInvoices: { ...inactive, amount: money(inactive.amount) },
      offsetImbalance: money(offsetImbalance),
    },
    months,
  };
}

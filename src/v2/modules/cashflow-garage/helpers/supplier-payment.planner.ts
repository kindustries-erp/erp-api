import { toMoney } from '@/v2/core/flows/debts';

/** Dòng phải trả NCC tối thiểu cần cho việc chia tiền chi. */
export interface SupplierLine {
  id: string;
  direction: string;
  partyType: string;
  partyKey?: string | null;
}

const isSupplier = (d: SupplierLine) =>
  d.direction === 'PAYABLE' && d.partyType === 'SUPPLIER';

/** Dòng phải trả NCC gốc (`party_key ''`, vật tư kho): nơi nhận tiền chi dư và hoa hồng không có dòng riêng. */
export function primarySupplierLine<T extends SupplierLine>(
  debts: T[],
): T | undefined {
  return (
    debts.find((d) => isSupplier(d) && !d.partyKey) ?? debts.find(isSupplier)
  );
}

/** Các dòng NCC theo thứ tự nhận tiền: dòng gốc trước, rồi NCC gia công theo `party_key`. */
export function supplierLinesInOrder<T extends SupplierLine>(debts: T[]): T[] {
  const primary = primarySupplierLine(debts);
  if (!primary) return [];
  const rest = debts
    .filter((d) => isSupplier(d) && d !== primary)
    .sort((a, b) =>
      (a.partyKey ?? '') < (b.partyKey ?? '')
        ? -1
        : (a.partyKey ?? '') > (b.partyKey ?? '')
          ? 1
          : 0,
    );
  return [primary, ...rest];
}

export interface PaymentPart<P, D> {
  payment: P;
  debt: D;
  amount: number;
}

/**
 * Chia các lần chi V1 vào các dòng NCC (hàm thuần): đi theo thứ tự chi, mỗi lần chi lấp dòng còn chỗ
 * theo `lines` (vật tư kho trước, phần dư sang NCC gia công). Hết chỗ thì phần còn lại vào dòng đầu
 * (thu dư), nên tổng đã trả của vụ việc không đổi.
 */
export function planSupplierPayments<P, D>(input: {
  lines: Array<{ debt: D; capacity: number }>;
  payments: Array<{ payment: P; amount: number }>;
}): PaymentPart<P, D>[] {
  const lines = input.lines.map((l) => ({
    debt: l.debt,
    room: Math.max(0, toMoney(l.capacity)),
  }));
  if (lines.length === 0) return [];
  const parts: PaymentPart<P, D>[] = [];
  for (const { payment, amount } of input.payments) {
    let left = toMoney(amount);
    const byDebt = new Map<D, number>();
    for (const line of lines) {
      if (left <= 0) break;
      const take = toMoney(Math.min(left, line.room));
      if (take <= 0) continue;
      line.room = toMoney(line.room - take);
      left = toMoney(left - take);
      byDebt.set(line.debt, take);
    }
    if (left > 0)
      byDebt.set(
        lines[0].debt,
        toMoney((byDebt.get(lines[0].debt) ?? 0) + left),
      );
    for (const [debt, part] of byDebt)
      parts.push({ payment, debt, amount: part });
  }
  return parts;
}

import { sameAmount } from './diagnosis-bank-match.rules';

/** Một bên của công nợ: phải thu hoặc trả, đã thu hoặc chi, còn thiếu, dư. */
export interface DebtSide {
  due: number;
  paid: number;
  short: number;
  over: number;
}

export type DebtState = 'FULL' | 'SHORT' | 'OVER' | 'NONE';

export const debtSide = (due: number, paid: number): DebtSide => ({
  due,
  paid,
  short: sameAmount(due, paid) ? 0 : Math.max(0, due - paid),
  over: sameAmount(due, paid) ? 0 : Math.max(0, paid - due),
});

/** Cộng nhiều khoản. Thiếu và dư tính riêng từng khoản rồi cộng, không bù qua lại. */
export const sumSides = (sides: DebtSide[]): DebtSide =>
  sides.reduce(
    (t, s) => ({
      due: t.due + s.due,
      paid: t.paid + s.paid,
      short: t.short + s.short,
      over: t.over + s.over,
    }),
    { due: 0, paid: 0, short: 0, over: 0 },
  );

export function debtState(s: DebtSide): DebtState {
  if (s.short) return 'SHORT';
  if (s.over) return 'OVER';
  return s.due || s.paid ? 'FULL' : 'NONE';
}

/**
 * Vị trí các khoản có thể bị trừ nhầm trong cùng một phiếu và cùng chiều: khoản này thiếu đúng bằng khoản kia
 * dư, hoặc tổng thiếu bằng tổng dư. Chỉ là dấu hiệu, kế toán xác nhận.
 */
export function swappedDebts(sides: DebtSide[]): number[] {
  const total = sumSides(sides);
  if (!total.short || !total.over) return [];
  const all = sameAmount(total.short, total.over);
  return sides.flatMap((s, i) => {
    if (!s.short && !s.over) return [];
    const pair = sides.some(
      (o) =>
        (s.short && o.over && sameAmount(s.short, o.over)) ||
        (s.over && o.short && sameAmount(s.over, o.short)),
    );
    return all || pair ? [i] : [];
  });
}

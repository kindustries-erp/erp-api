import { b03CodeOf } from '../constants/cashflow-attributes.constants';
import {
  B03_LINES,
  B03_TOTALS,
  type B03LineDefinition,
  type B03RowCode,
} from '../constants/cashflow-b03.constants';

/** Thu chi của một tháng theo mục đích (một dòng của `B03_FLOWS_SQL`). */
export interface B03FlowRow {
  month: number;
  purpose: string | null;
  cashIn: number;
  cashOut: number;
}

export interface B03ReportRow extends B03LineDefinition {
  /** 12 tháng; thu dương, chi âm như B03 (chi trình bày trong ngoặc). */
  months: number[];
  /** Cả năm: chỉ tiêu dòng là tổng 12 tháng; 60 là đầu năm, 70 là cuối năm. */
  total: number;
}

const round = (v: number): number => Math.round(v * 100) / 100;
const zeros = (): number[] => Array.from({ length: 12 }, () => 0);
const sumOf = (values: number[]): number =>
  round(values.reduce((s, v) => s + v, 0));

/**
 * Dựng ma trận chỉ tiêu × tháng. Chỉ tiêu theo mục đích và chiều (`b03CodeOf`); mục đích trống,
 * lạ hoặc sai chiều vào "Chưa phân loại"; chuyển nội bộ tách riêng.
 * 70 = 60 + 50 + dòng ngoài B03, nên 70 luôn khớp số dư thật của danh mục.
 */
export function buildB03Rows(
  flows: readonly B03FlowRow[],
  opening: number,
): B03ReportRow[] {
  const values = new Map<B03RowCode, number[]>(
    B03_LINES.map((l) => [l.code, zeros()]),
  );
  const add = (code: B03RowCode, month: number, amount: number) => {
    const row = values.get(code)!;
    row[month] = round(row[month] + amount);
  };
  for (const flow of flows) {
    const m = flow.month - 1;
    if (m < 0 || m > 11) continue;
    const cashIn = Number(flow.cashIn) || 0;
    const cashOut = Number(flow.cashOut) || 0;
    if (flow.purpose === 'INTERNAL_TRANSFER') {
      add('INTERNAL', m, cashIn - cashOut);
      continue;
    }
    if (cashIn) add(b03CodeOf(flow.purpose, 'IN') ?? 'UNCLASSIFIED', m, cashIn);
    if (cashOut) {
      add(b03CodeOf(flow.purpose, 'OUT') ?? 'UNCLASSIFIED', m, -cashOut);
    }
  }
  for (const [total, codes] of Object.entries(B03_TOTALS)) {
    for (let m = 0; m < 12; m++) {
      add(total as B03RowCode, m, sumOf(codes.map((c) => values.get(c)![m])));
    }
  }
  for (let m = 0; m < 12; m++) {
    add(
      '50',
      m,
      sumOf(['20', '30', '40'].map((c) => values.get(c as B03RowCode)![m])),
    );
    const start = m === 0 ? opening : values.get('70')![m - 1];
    add('60', m, start);
    add(
      '70',
      m,
      sumOf([
        start,
        ...(['50', 'UNCLASSIFIED', 'INTERNAL'] as const).map(
          (c) => values.get(c)![m],
        ),
      ]),
    );
  }
  return B03_LINES.map((line) => {
    const months = values.get(line.code)!;
    const total =
      line.code === '60'
        ? months[0]
        : line.code === '70'
          ? months[11]
          : sumOf(months);
    return { ...line, months, total };
  });
}

import type { B02LineDefinition, B02Measure } from '../constants/b02.catalog';
import type {
  AccountMonthRow,
  StatementRow,
} from '../constants/financial-statement.types';
import { applyFormulas, round2, zeros } from './statement-math.helper';

const measure = (row: AccountMonthRow, m: B02Measure): number => {
  const debit = Number(row.debit) || 0;
  const credit = Number(row.credit) || 0;
  switch (m) {
    case 'CREDIT':
      return credit;
    case 'DEBIT':
      return debit;
    case 'NET_CREDIT':
      return credit - debit;
    case 'NET_DEBIT':
      return debit - credit;
  }
};

/**
 * B02 theo tháng: chỉ tiêu dòng cộng phát sinh trong tháng của các TK khớp tiền tố; tháng 0
 * (trước đầu năm) bị bỏ qua. Chỉ tiêu tổng tính theo công thức của catalog.
 */
export function buildB02Rows(
  lines: readonly B02LineDefinition[],
  accounts: readonly AccountMonthRow[],
): StatementRow[] {
  const values = new Map<string, number[]>();
  for (const line of lines) {
    if (!line.source) continue;
    const months = zeros();
    for (const row of accounts) {
      if (row.month < 1 || row.month > 12) continue;
      for (const [prefix, m] of line.source) {
        if (!row.code.startsWith(prefix)) continue;
        months[row.month - 1] = round2(months[row.month - 1] + measure(row, m));
      }
    }
    values.set(line.code, months);
  }
  applyFormulas(lines, values, 12);
  return lines.map((line) => {
    const months = values.get(line.code)!;
    return {
      ...line,
      months,
      total: round2(months.reduce((s, v) => s + v, 0)),
    };
  });
}

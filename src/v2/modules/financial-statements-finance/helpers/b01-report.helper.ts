import type { B01Catalog } from '../constants/b01.catalog';
import type {
  AccountMonthRow,
  StatementLineDefinition,
  StatementRow,
} from '../constants/financial-statement.types';
import {
  applyFormulas,
  longestPrefix,
  round2,
  zeros,
} from './statement-math.helper';

/** Số dư TK chưa có trong bảng ánh xạ; khác 0 thì Tài sản lệch Nguồn vốn. */
export const B01_UNMAPPED: StatementLineDefinition = {
  code: 'UNMAPPED',
  label: 'TK chưa ánh xạ vào chỉ tiêu (dư Nợ − dư Có)',
  kind: 'extra',
};
/** Tổng tài sản − tổng nguồn vốn; khác 0 khi còn TK chưa ánh xạ hoặc bút toán lệch. */
export const B01_DIFF: StatementLineDefinition = {
  code: 'DIFF',
  label: 'Chênh lệch Tài sản − Nguồn vốn (phải bằng 0)',
  kind: 'extra',
};

/**
 * B01 theo tháng. Cột 0 = đầu năm, cột 1..12 = cuối từng tháng. Số dư mỗi TK gốc (dư Nợ − dư Có)
 * lũy kế từ tháng 0, rồi chia vào chỉ tiêu theo quy tắc tiền tố dài nhất.
 */
export function buildB01Rows(
  catalog: B01Catalog,
  accounts: readonly AccountMonthRow[],
): StatementRow[] {
  const width = 13;
  const byCode = new Map<string, number[]>();
  for (const row of accounts) {
    if (row.month < 0 || row.month > 12) continue;
    const flow = byCode.get(row.code) ?? zeros(width);
    flow[row.month] = round2(
      flow[row.month] + (Number(row.debit) || 0) - (Number(row.credit) || 0),
    );
    byCode.set(row.code, flow);
  }
  const values = new Map<string, number[]>();
  const add = (code: string, i: number, v: number) => {
    const arr = values.get(code) ?? zeros(width);
    arr[i] = round2(arr[i] + v);
    values.set(code, arr);
  };
  for (const [code, flow] of byCode) {
    const rule = longestPrefix(code, catalog.rules);
    let balance = 0;
    for (let i = 0; i < width; i++) {
      balance = round2(balance + flow[i]);
      if (!balance) continue;
      if (!rule) add(B01_UNMAPPED.code, i, balance);
      else if (rule.asset && (balance > 0 || !rule.source))
        add(rule.asset, i, balance);
      else if (rule.source) add(rule.source, i, -balance);
    }
  }
  applyFormulas(catalog.lines, values, width);
  const [assetTotal, sourceTotal] = catalog.check;
  const asset = values.get(assetTotal)!;
  const source = values.get(sourceTotal)!;
  const unmapped = values.get(B01_UNMAPPED.code) ?? zeros(width);
  values.set(
    B01_DIFF.code,
    asset.map((v, i) => round2(v - source[i])),
  );
  values.set(B01_UNMAPPED.code, unmapped);
  return [...catalog.lines, B01_UNMAPPED, B01_DIFF].map((line) => {
    const all = values.get(line.code)!;
    return { ...line, opening: all[0], months: all.slice(1), total: all[12] };
  });
}

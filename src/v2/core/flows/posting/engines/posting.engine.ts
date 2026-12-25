import { createHash } from 'crypto';
import {
  DEFAULT_RULE_CODE,
  type AmountBase,
  type PostingDefaults,
  type PostingDraft,
  type PostingLine,
  type PostingRule,
  type PostingRuleLine,
  type PostingSource,
  type PostingWarningCode,
  type RuleSide,
} from '../contracts/posting-flow-core.contract';

const cents = (value: number): number => Math.round((value || 0) * 100);

type Amounts = Record<AmountBase, number>;

/**
 * Tiền theo gốc (đơn vị xu). Thuế chỉ tách khi trước thuế + thuế khớp tổng trong 1đ;
 * phần lệch dồn vào tiền trước thuế để bút toán luôn cân.
 */
function amounts(source: PostingSource): Amounts {
  const total = cents(source.total);
  const preVat = cents(source.preVat);
  const vat = cents(source.vat);
  const split = preVat > 0 && vat > 0 && Math.abs(preVat + vat - total) <= 100;
  return {
    TOTAL: total,
    PRE_VAT: split ? total - vat : total,
    VAT: split ? vat : 0,
  };
}

function pickRule(source: PostingSource, rules: PostingRule[]) {
  const inDirection = rules.filter((r) => r.direction === source.direction);
  const exact = source.classificationCode
    ? inDirection.find(
        (r) => r.classificationCode === source.classificationCode,
      )
    : undefined;
  return (
    exact ??
    inDirection.find((r) => r.classificationCode === DEFAULT_RULE_CODE) ??
    null
  );
}

/** Quy tắc tạm khi chưa có quy tắc: một vế là tài khoản tạm. */
function tempRule(
  source: PostingSource,
  defaults: PostingDefaults,
): PostingRuleLine[] {
  const fixed = (side: RuleSide, accountId: string): PostingRuleLine => ({
    side,
    accountSource: 'FIXED',
    accountId,
    amountBase: 'TOTAL',
  });
  const money = (side: RuleSide): PostingRuleLine => ({
    side,
    accountSource: 'MONEY',
    accountId: null,
    amountBase: 'TOTAL',
  });
  if (source.scope === 'INVOICE') {
    return source.direction === 'IN'
      ? [
          fixed('DEBIT', defaults.tempPurchaseId),
          fixed('CREDIT', defaults.payableId),
        ]
      : [
          fixed('DEBIT', defaults.receivableId),
          fixed('CREDIT', defaults.tempSaleId),
        ];
  }
  return source.direction === 'IN'
    ? [money('DEBIT'), fixed('CREDIT', defaults.tempCashId)]
    : [fixed('DEBIT', defaults.tempCashId), money('CREDIT')];
}

const toLine = (
  side: RuleSide,
  accountId: string,
  value: number,
  description: string,
  invoiceFlag: number | null,
  partnerId?: string | null,
): PostingLine => ({
  accountId,
  debit: side === 'DEBIT' ? value / 100 : 0,
  credit: side === 'CREDIT' ? value / 100 : 0,
  description,
  invoiceFlag,
  ...(partnerId ? { partnerId } : {}),
});

const tempAccountFor = (
  source: PostingSource,
  defaults: PostingDefaults,
): string => {
  if (source.scope === 'CASHFLOW') return defaults.tempCashId;
  if (source.scope === 'STOCK') return defaults.tempPurchaseId;
  return source.direction === 'IN'
    ? defaults.tempPurchaseId
    : defaults.tempSaleId;
};

const debitFirst = (lines: PostingLine[]): PostingLine[] =>
  lines.sort((a, b) => Number(b.debit > 0) - Number(a.debit > 0));

/** Cảnh báo theo tài khoản cuối cùng của các dòng, rồi xếp Nợ trước Có. */
function finish(
  lines: PostingLine[],
  warnings: Set<PostingWarningCode>,
  defaults: PostingDefaults,
): Pick<PostingDraft, 'lines' | 'warnings'> {
  if (lines.some((l) => defaults.tempAccountIds.includes(l.accountId))) {
    warnings.add('TEMP_ACCOUNT');
  }
  if (touchesParentAccount(lines, defaults)) warnings.add('PARENT_ACCOUNT');
  return { lines: debitFirst(lines), warnings: [...warnings] };
}

/** Nguồn đã dựng sẵn dòng (kho): dùng thẳng, dòng thiếu tài khoản rơi vào tài khoản tạm. */
function buildPrebuilt(
  source: PostingSource,
  defaults: PostingDefaults,
): Pick<PostingDraft, 'lines' | 'warnings'> {
  const warnings = new Set<PostingWarningCode>(source.warnings ?? []);
  const lines: PostingLine[] = [];
  for (const line of source.lines ?? []) {
    const value = cents(line.amount);
    if (value <= 0) continue;
    lines.push({
      ...toLine(
        line.side,
        line.accountId ?? tempAccountFor(source, defaults),
        value,
        line.description ?? source.description,
        line.invoiceFlag ?? source.invoiceFlag ?? null,
      ),
      ...(line.branchId && { branchId: line.branchId }),
    });
  }
  return finish(lines, warnings, defaults);
}

/**
 * Tách phần tiền trước thuế (`value`, đơn vị xu) theo tài khoản của mã hàng. Trả các phần đã gộp theo
 * tài khoản và số còn lại cho tài khoản của quy tắc. Lệch làm tròn trong 1đ dồn vào phần cuối.
 */
function splitByItems(
  source: PostingSource,
  value: number,
): { parts: [string, number][]; rest: number; missing: boolean } {
  const parts = new Map<string, number>();
  let rest = value;
  let missing = false;
  let last: string | null = null;
  for (const item of source.itemLines ?? []) {
    const amount = Math.min(cents(item.amount), rest);
    if (amount <= 0) continue;
    if (!item.accountId) {
      missing = true;
      continue;
    }
    parts.set(item.accountId, (parts.get(item.accountId) ?? 0) + amount);
    rest -= amount;
    last = item.accountId;
  }
  if (last && !missing && rest > 0 && rest <= 100) {
    parts.set(last, parts.get(last)! + rest);
    rest = 0;
  }
  return { parts: [...parts], rest, missing };
}

/** Hàm thuần: chứng từ + quy tắc → dòng bút toán cân Nợ Có và cảnh báo. */
export function buildPosting(
  source: PostingSource,
  rules: PostingRule[],
  defaults: PostingDefaults,
): Pick<PostingDraft, 'lines' | 'warnings'> {
  if (source.lines) return buildPrebuilt(source, defaults);
  const base = amounts(source);
  const warnings = new Set<PostingWarningCode>(source.warnings ?? []);
  const lines: PostingLine[] = [];

  // Phần đã cấn vào công nợ (chỉ dòng tiền): ghi vế đối ứng của tiền vào 131/331.
  const counterSide: RuleSide = source.direction === 'IN' ? 'CREDIT' : 'DEBIT';
  let settled = 0;
  for (const item of source.settlements) {
    const value = Math.min(cents(item.amount), base.TOTAL - settled);
    if (value <= 0) continue;
    settled += value;
    // Phần cấn vào hóa đơn luôn là giao dịch có hóa đơn.
    lines.push(
      toLine(
        counterSide,
        item.accountId,
        value,
        item.description,
        item.invoiceFlag ?? 1,
      ),
    );
  }
  const remainder = base.TOTAL - settled;

  let ruleLines: PostingRuleLine[];
  if (settled > 0 && remainder === 0) {
    // Cấn hết: không cần quy tắc mục đích, chỉ còn vế tiền.
    ruleLines = tempRule(source, defaults).filter(
      (l) => l.accountSource === 'MONEY',
    );
  } else {
    const rule = pickRule(source, rules);
    if (!rule) warnings.add('NO_RULE');
    else if (
      source.classificationCode &&
      rule.classificationCode !== source.classificationCode
    ) {
      warnings.add('FALLBACK_RULE');
    }
    ruleLines = rule ? rule.lines : tempRule(source, defaults);
  }

  // Vế giá trị hàng: mua là Nợ, bán là Có. Chỉ tách một dòng quy tắc, dòng thuế không tách.
  const itemSide: RuleSide = source.direction === 'IN' ? 'DEBIT' : 'CREDIT';
  let itemsDone = !source.itemLines?.length;

  for (const ruleLine of ruleLines) {
    const isMoney = ruleLine.accountSource === 'MONEY';
    let value = base[ruleLine.amountBase];
    // Vế không phải tiền chỉ còn nhận phần chưa cấn.
    if (settled > 0 && !isMoney) value = remainder;
    if (
      !itemsDone &&
      ruleLine.side === itemSide &&
      ruleLine.amountBase !== 'VAT'
    ) {
      itemsDone = true;
      const split = splitByItems(source, value);
      if (split.missing) warnings.add('ITEM_ACCOUNT_MISSING');
      for (const [itemAccountId, part] of split.parts) {
        lines.push(
          toLine(
            itemSide,
            itemAccountId,
            part,
            source.description,
            source.invoiceFlag ?? null,
          ),
        );
      }
      value = split.rest;
    }
    if (value <= 0) continue;
    const accountId =
      (isMoney ? source.moneyAccountId : ruleLine.accountId) ??
      tempAccountFor(source, defaults);
    lines.push(
      toLine(
        ruleLine.side,
        accountId,
        value,
        ruleLine.amountBase === 'VAT'
          ? `${source.description} - Thuế GTGT`
          : source.description,
        source.invoiceFlag ?? null,
      ),
    );
  }
  for (const extra of source.extraLines ?? []) {
    const value = cents(extra.amount);
    if (value <= 0) continue;
    lines.push(
      toLine(
        extra.side,
        extra.accountId ?? tempAccountFor(source, defaults),
        value,
        extra.description ?? source.description,
        extra.invoiceFlag ?? source.invoiceFlag ?? null,
        extra.partnerId,
      ),
    );
  }

  return finish(lines, warnings, defaults);
}

export function isBalanced(
  lines: readonly { debit: number; credit: number }[],
): boolean {
  const debit = lines.reduce((sum, l) => sum + cents(l.debit), 0);
  const credit = lines.reduce((sum, l) => sum + cents(l.credit), 0);
  return lines.length > 0 && debit === credit && debit > 0;
}

/**
 * Dấu vân tay phần chứng từ nguồn quyết định cách hạch toán. Không gồm diễn giải.
 * Nguồn không có dòng dựng sẵn giữ nguyên dấu vân tay cũ.
 * Chi nhánh và cờ hóa đơn chỉ tham gia khi `dimensional` (bút toán dính tài khoản
 * đã tách): chứng từ không dính tài khoản tách giữ nguyên dấu vân tay cũ.
 */
export function fingerprintSource(
  source: PostingSource,
  dimensional = false,
): string {
  const settlements = source.settlements
    .map((s) => `${s.accountId}:${cents(s.amount)}`)
    .sort();
  const parts: unknown[] = [
    source.direction,
    source.classificationCode,
    cents(source.total),
    cents(source.preVat),
    cents(source.vat),
    source.moneyAccountId,
    source.date,
    settlements,
  ];
  // Dòng dựng sẵn quyết định bút toán: tài khoản hay số tiền đổi là chứng từ đổi.
  if (source.lines) {
    parts.push(
      source.lines
        .map((l) => {
          const flag = dimensional && l.invoiceFlag != null;
          const base = `${l.side}:${l.accountId}:${cents(l.amount)}${
            l.branchId ? `:${l.branchId}` : ''
          }`;
          return flag ? `${base}:${l.invoiceFlag}` : base;
        })
        .sort(),
    );
  }
  if (source.itemLines?.length) {
    parts.push(
      source.itemLines.map((l) => `${l.accountId}:${cents(l.amount)}`).sort(),
    );
  }
  // Chỉ thêm khi có, để chứng từ không có dòng ghi thêm giữ nguyên dấu vân tay.
  if (source.extraLines?.length) {
    parts.push(
      source.extraLines
        .map(
          (l) =>
            `${l.side}:${l.accountId}:${cents(l.amount)}:${l.invoiceFlag ?? ''}${
              l.partnerId ? `:${l.partnerId}` : ''
            }`,
        )
        .sort(),
    );
  }
  if (dimensional) {
    parts.push([...source.branchIds].sort(), source.invoiceFlag ?? null);
    // Chỉ thêm khi có, để bút toán cũ không ghim giữ nguyên dấu vân tay.
    if (source.pinnedDimensions?.length) {
      parts.push(
        source.pinnedDimensions
          .map((p) => `${p.accountId}:${p.branchId}:${p.invoiceFlag}`)
          .sort(),
      );
    }
  }
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

/** Bút toán có dòng rơi vào tài khoản đã tách hay không. */
export function touchesSplitAccount(
  lines: readonly { accountId: string }[],
  defaults: PostingDefaults,
): boolean {
  const split = defaults.splitAccountIds;
  return !!split?.length && lines.some((l) => split.includes(l.accountId));
}

/** Bút toán có dòng nằm ở tài khoản tổng hợp (đã có tài khoản chi tiết) hay không. */
export function touchesParentAccount(
  lines: readonly { accountId: string }[],
  defaults: PostingDefaults,
): boolean {
  const parents = defaults.parentAccountIds;
  return !!parents?.length && lines.some((l) => parents.includes(l.accountId));
}

import type { PostingRuleLine } from '@/v2/core/posting-flow-core';
import { findRuleLinesError } from './posting-rule.helper';

const line = (
  side: PostingRuleLine['side'],
  amountBase: PostingRuleLine['amountBase'] = 'TOTAL',
  accountSource: PostingRuleLine['accountSource'] = 'FIXED',
): PostingRuleLine => ({
  side,
  amountBase,
  accountSource,
  accountId: accountSource === 'FIXED' ? 'acc' : null,
});

describe('findRuleLinesError', () => {
  it('accepts a purchase rule splitting VAT', () => {
    expect(
      findRuleLinesError('INVOICE', 'IN', [
        line('DEBIT', 'PRE_VAT'),
        line('DEBIT', 'VAT'),
        line('CREDIT'),
      ]),
    ).toBeNull();
  });

  it('rejects sides that do not cover the same amounts', () => {
    expect(
      findRuleLinesError('INVOICE', 'IN', [
        line('DEBIT', 'PRE_VAT'),
        line('CREDIT'),
      ]),
    ).toMatch('không khớp');
  });

  it('rejects a one-sided rule', () => {
    expect(findRuleLinesError('INVOICE', 'IN', [line('DEBIT')])).toMatch(
      'ít nhất',
    );
  });

  it('rejects a money account on an invoice rule', () => {
    expect(
      findRuleLinesError('INVOICE', 'IN', [
        line('DEBIT'),
        line('CREDIT', 'TOTAL', 'MONEY'),
      ]),
    ).toMatch('tiền');
  });

  it('keeps the money account on the money side of cashflow rules', () => {
    const rule = [line('DEBIT'), line('CREDIT', 'TOTAL', 'MONEY')];
    expect(findRuleLinesError('CASHFLOW', 'OUT', rule)).toBeNull();
    expect(findRuleLinesError('CASHFLOW', 'IN', rule)).toMatch('phía Nợ');
  });

  it('requires an account on fixed lines', () => {
    expect(
      findRuleLinesError('INVOICE', 'OUT', [
        { ...line('DEBIT'), accountId: null },
        line('CREDIT'),
      ]),
    ).toMatch('chọn tài khoản');
  });
});

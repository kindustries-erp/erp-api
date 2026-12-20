import type {
  PostingDefaults,
  PostingRule,
  PostingRuleLine,
  PostingSource,
} from '../contracts/posting-flow-core.contract';
import {
  buildPosting,
  fingerprintSource,
  isBalanced,
  touchesSplitAccount,
} from './posting.engine';

const defaults: PostingDefaults = {
  tempPurchaseId: 'T3',
  tempSaleId: 'T2',
  tempCashId: 'T1',
  receivableId: '131',
  payableId: '331',
  tempAccountIds: ['T1', 'T2', 'T3'],
};

const line = (
  side: 'DEBIT' | 'CREDIT',
  accountId: string | null,
  amountBase: 'TOTAL' | 'PRE_VAT' | 'VAT' = 'TOTAL',
): PostingRuleLine => ({
  side,
  accountId,
  accountSource: accountId ? 'FIXED' : 'MONEY',
  amountBase,
});

const purchase: PostingRule = {
  id: 'r1',
  direction: 'IN',
  classificationCode: 'VF_PARTS',
  lines: [
    line('DEBIT', '1561', 'PRE_VAT'),
    line('DEBIT', '1331', 'VAT'),
    line('CREDIT', '331'),
  ],
};

const source = (patch: Partial<PostingSource> = {}): PostingSource => ({
  sourceType: 'INVOICE',
  sourceId: 's1',
  scope: 'INVOICE',
  direction: 'IN',
  classificationCode: 'VF_PARTS',
  total: 1100,
  preVat: 1000,
  vat: 100,
  moneyAccountId: null,
  settlements: [],
  date: '2026-12-01',
  documentDate: '2026-12-01',
  description: 'HD1',
  subjectName: null,
  reference: 'HD1',
  branchIds: [],
  ...patch,
});

const flat = (lines: { accountId: string; debit: number; credit: number }[]) =>
  lines.map((l) => [l.accountId, l.debit, l.credit]);

describe('buildPosting', () => {
  it.each([
    [
      'tách được thuế',
      { total: 1100, preVat: 1000, vat: 100 },
      [
        ['1561', 1000, 0],
        ['1331', 100, 0],
        ['331', 0, 1100],
      ],
    ],
    [
      'không có thuế',
      { total: 1000, preVat: 1000, vat: 0 },
      [
        ['1561', 1000, 0],
        ['331', 0, 1000],
      ],
    ],
  ])('hóa đơn mua: %s', (_, money, expected) => {
    const { lines, warnings } = buildPosting(
      source(money),
      [purchase],
      defaults,
    );
    expect(flat(lines)).toEqual(expected);
    expect(warnings).toEqual([]);
  });

  it('thuế lệch quá 1đ vẫn cân Nợ Có', () => {
    const { lines } = buildPosting(
      source({ total: 1200, preVat: 1000, vat: 100 }),
      [purchase],
      defaults,
    );
    expect(isBalanced(lines)).toBe(true);
  });

  it('dồn phần lệch dưới 1đ vào tiền trước thuế để cân', () => {
    const { lines } = buildPosting(
      source({ total: 1100.5, preVat: 1000, vat: 100 }),
      [purchase],
      defaults,
    );
    expect(isBalanced(lines)).toBe(true);
    expect(lines[0].debit).toBe(1000.5);
  });

  it('thiếu quy tắc thì dùng tài khoản tạm và vẫn cân', () => {
    const result = buildPosting(source(), [], defaults);
    expect(flat(result.lines)).toEqual([
      ['T3', 1100, 0],
      ['331', 0, 1100],
    ]);
    expect(result.warnings).toEqual(['NO_RULE', 'TEMP_ACCOUNT']);
  });

  it('phân loại chưa có quy tắc thì rơi về `*` kèm cảnh báo', () => {
    const fallback = { ...purchase, id: 'r2', classificationCode: '*' };
    const result = buildPosting(
      source({ classificationCode: 'KHAC' }),
      [fallback],
      defaults,
    );
    expect(result.warnings).toEqual(['FALLBACK_RULE']);
  });

  const salary: PostingRule = {
    id: 'c1',
    direction: 'OUT',
    classificationCode: 'OPERATING:OPEX',
    lines: [line('DEBIT', '6428'), line('CREDIT', null)],
  };
  const payment = (settled: number) =>
    source({
      sourceType: 'BANK',
      scope: 'CASHFLOW',
      direction: 'OUT',
      classificationCode: 'OPERATING:OPEX',
      total: 1000,
      preVat: 1000,
      vat: 0,
      moneyAccountId: '1121',
      settlements: settled
        ? [{ accountId: '331', amount: settled, description: 'cấn HD' }]
        : [],
    });

  it('dòng tiền chưa cấn: theo quy tắc mục đích và tài khoản tiền', () => {
    expect(flat(buildPosting(payment(0), [salary], defaults).lines)).toEqual([
      ['6428', 1000, 0],
      ['1121', 0, 1000],
    ]);
  });

  it('cấn một phần: phần cấn vào 331, phần dư theo mục đích', () => {
    expect(flat(buildPosting(payment(400), [salary], defaults).lines)).toEqual([
      ['331', 400, 0],
      ['6428', 600, 0],
      ['1121', 0, 1000],
    ]);
  });

  it('cấn hết: không cần quy tắc mục đích', () => {
    const result = buildPosting(payment(1000), [], defaults);
    expect(flat(result.lines)).toEqual([
      ['331', 1000, 0],
      ['1121', 0, 1000],
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('vân tay đổi khi số cấn đổi, không đổi khi đổi diễn giải', () => {
    expect(fingerprintSource(payment(0))).not.toBe(
      fingerprintSource(payment(400)),
    );
    expect(fingerprintSource(payment(0))).toBe(
      fingerprintSource({ ...payment(0), description: 'khác' }),
    );
  });

  describe('chiều chi nhánh và hóa đơn', () => {
    const flags = (
      lines: { accountId: string; invoiceFlag?: number | null }[],
    ) => lines.map((l) => [l.accountId, l.invoiceFlag ?? null]);

    it('hóa đơn: mọi dòng mang cờ hóa đơn của nguồn', () => {
      const { lines } = buildPosting(
        source({ invoiceFlag: 1 }),
        [purchase],
        defaults,
      );
      expect(flags(lines)).toEqual([
        ['1561', 1],
        ['1331', 1],
        ['331', 1],
      ]);
    });

    it('thu chi: phần cấn hóa đơn luôn Y = 1, phần còn lại theo chứng từ', () => {
      const { lines } = buildPosting(
        { ...payment(400), invoiceFlag: 0 },
        [salary],
        defaults,
      );
      expect(flags(lines)).toEqual([
        ['331', 1],
        ['6428', 0],
        ['1121', 0],
      ]);
    });

    it('chứng từ chưa xác định hóa đơn: dòng quy tắc để trống cờ', () => {
      const { lines } = buildPosting(payment(400), [salary], defaults);
      expect(flags(lines)).toEqual([
        ['331', 1],
        ['6428', null],
        ['1121', null],
      ]);
    });

    it('vân tay thường không đổi theo chi nhánh và cờ hóa đơn', () => {
      expect(fingerprintSource(source())).toBe(
        fingerprintSource(source({ branchIds: ['pq'], invoiceFlag: 0 })),
      );
    });

    it('vân tay có chiều đổi khi đổi chi nhánh hoặc cờ hóa đơn, không phụ thuộc thứ tự chi nhánh', () => {
      const base = source({ branchIds: ['pq', 'dt'], invoiceFlag: 1 });
      const print = fingerprintSource(base, true);
      expect(print).not.toBe(fingerprintSource(base));
      expect(print).toBe(
        fingerprintSource({ ...base, branchIds: ['dt', 'pq'] }, true),
      );
      expect(print).not.toBe(
        fingerprintSource({ ...base, branchIds: ['pq'] }, true),
      );
      expect(print).not.toBe(
        fingerprintSource({ ...base, invoiceFlag: 0 }, true),
      );
    });

    it('nhận biết bút toán dính tài khoản đã tách', () => {
      const lines = [{ accountId: '1561' }, { accountId: '331' }];
      expect(touchesSplitAccount(lines, defaults)).toBe(false);
      expect(
        touchesSplitAccount(lines, { ...defaults, splitAccountIds: ['331'] }),
      ).toBe(true);
      expect(
        touchesSplitAccount(lines, { ...defaults, splitAccountIds: ['156'] }),
      ).toBe(false);
    });
  });
});

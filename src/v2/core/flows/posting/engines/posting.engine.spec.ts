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
  touchesParentAccount,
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

  it('dòng ghi thêm: chuyển phần đã nhận hàng từ sổ không hóa đơn sang sổ có hóa đơn', () => {
    const accepted = source({
      invoiceFlag: 1,
      itemLines: [{ accountId: '6422', amount: 1000 }],
      extraLines: [
        { side: 'CREDIT', accountId: '6422', amount: 1000, invoiceFlag: 0 },
        { side: 'DEBIT', accountId: '331', amount: 1000, invoiceFlag: 0 },
      ],
    });
    const { lines } = buildPosting(accepted, [purchase], defaults);
    const rows = lines.map((l) =>
      [l.accountId, l.debit, l.credit, l.invoiceFlag].join(':'),
    );
    expect(rows.sort()).toEqual(
      [
        '6422:1000:0:1',
        '1331:100:0:1',
        '331:0:1100:1',
        '6422:0:1000:0',
        '331:1000:0:0',
      ].sort(),
    );
    expect(isBalanced(lines)).toBe(true);
    // Số đã nhận đổi thì chứng từ đổi; hóa đơn không có dòng ghi thêm giữ vân tay cũ.
    expect(fingerprintSource(accepted)).not.toBe(fingerprintSource(source()));
    expect(fingerprintSource(source({ extraLines: [] }))).toBe(
      fingerprintSource(source()),
    );
  });

  it('dòng ghi thêm mang đối tượng riêng thì dòng bút toán giữ đối tượng đó', () => {
    const extra = (partnerId?: string) =>
      source({
        invoiceFlag: 1,
        extraLines: [
          { side: 'CREDIT', accountId: '1561', amount: 500, invoiceFlag: 0 },
          {
            side: 'DEBIT',
            accountId: '331',
            amount: 500,
            invoiceFlag: 0,
            ...(partnerId && { partnerId }),
          },
        ],
      });
    const { lines } = buildPosting(extra('ncc-b'), [purchase], defaults);
    expect(lines.filter((l) => l.partnerId).map((l) => l.partnerId)).toEqual([
      'ncc-b',
    ]);
    expect(
      buildPosting(extra(), [purchase], defaults).lines.some(
        (l) => 'partnerId' in l,
      ),
    ).toBe(false);
    // Đổi đối tượng của dòng là chứng từ đổi; không có đối tượng riêng thì vân tay như cũ.
    expect(fingerprintSource(extra('ncc-b'))).not.toBe(
      fingerprintSource(extra()),
    );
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

  it('vân tay: ghim vế tiền chỉ tính khi bật tách, không ghim thì giữ vân tay cũ', () => {
    const pin = {
      accountId: '1121',
      branchId: 'b-dt',
      invoiceFlag: 1 as const,
    };
    const base = payment(0);
    const pinned = { ...base, pinnedDimensions: [pin] };
    expect(fingerprintSource(pinned)).toBe(fingerprintSource(base));
    expect(fingerprintSource(pinned, true)).not.toBe(
      fingerprintSource(base, true),
    );
    expect(fingerprintSource({ ...base, pinnedDimensions: [] }, true)).toBe(
      fingerprintSource(base, true),
    );
    const otherBook = {
      ...base,
      pinnedDimensions: [{ ...pin, invoiceFlag: 0 as const }],
    };
    expect(fingerprintSource(otherBook, true)).not.toBe(
      fingerprintSource(pinned, true),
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

describe('buildPosting: dòng dựng sẵn (kho)', () => {
  const stock = (patch: Partial<PostingSource> = {}): PostingSource =>
    source({
      sourceType: 'STOCK_ISSUE',
      scope: 'STOCK',
      direction: 'OUT',
      classificationCode: null,
      total: 500,
      preVat: 500,
      vat: 0,
      description: 'GSI-1',
      invoiceFlag: 0,
      lines: [
        { side: 'DEBIT', accountId: '632', amount: 500 },
        { side: 'CREDIT', accountId: '1561', amount: 300 },
        { side: 'CREDIT', accountId: '1562', amount: 200 },
      ],
      ...patch,
    });

  it('dùng thẳng dòng của adapter, không tra quy tắc, bút toán cân và mang cờ hóa đơn', () => {
    const { lines, warnings } = buildPosting(stock(), [purchase], defaults);
    expect(flat(lines)).toEqual([
      ['632', 500, 0],
      ['1561', 0, 300],
      ['1562', 0, 200],
    ]);
    expect(warnings).toEqual([]);
    expect(isBalanced(lines)).toBe(true);
    expect(lines.every((l) => l.invoiceFlag === 0)).toBe(true);
    expect(lines[0].description).toBe('GSI-1');
  });

  it('dòng thiếu tài khoản rơi vào tài khoản tạm, giữ cảnh báo của adapter', () => {
    const { lines, warnings } = buildPosting(
      stock({
        lines: [
          { side: 'DEBIT', accountId: null, amount: 500 },
          { side: 'CREDIT', accountId: '1561', amount: 500 },
        ],
        warnings: ['ITEM_ACCOUNT_MISSING'],
      }),
      [],
      defaults,
    );
    expect(flat(lines)).toEqual([
      ['T3', 500, 0],
      ['1561', 0, 500],
    ]);
    expect(warnings.sort()).toEqual(['ITEM_ACCOUNT_MISSING', 'TEMP_ACCOUNT']);
    expect(warnings).not.toContain('NO_RULE');
  });

  it('bỏ dòng số tiền không dương', () => {
    const { lines } = buildPosting(
      stock({
        lines: [
          { side: 'DEBIT', accountId: '632', amount: 500 },
          { side: 'CREDIT', accountId: '1561', amount: 500 },
          { side: 'CREDIT', accountId: '1562', amount: 0 },
        ],
      }),
      [],
      defaults,
    );
    expect(lines).toHaveLength(2);
  });

  it('vân tay đổi khi tài khoản hoặc số tiền của dòng đổi; nguồn không có dòng giữ vân tay cũ', () => {
    const base = fingerprintSource(stock());
    const otherAccount = stock();
    otherAccount.lines![1] = { side: 'CREDIT', accountId: '1563', amount: 300 };
    expect(fingerprintSource(otherAccount)).not.toBe(base);
    expect(fingerprintSource(stock())).toBe(base);
    const plain = source();
    expect(fingerprintSource({ ...plain, lines: undefined })).toBe(
      fingerprintSource(plain),
    );
  });
});

describe('buildPosting: tách tiền hàng theo mã hàng', () => {
  it('hóa đơn mua: phần đã ghép vào tài khoản của mã hàng, phần còn lại theo quy tắc, thuế giữ nguyên', () => {
    const { lines, warnings } = buildPosting(
      source({
        itemLines: [
          { accountId: '1563', amount: 300 },
          { accountId: '1563', amount: 100 },
        ],
      }),
      [purchase],
      defaults,
    );
    expect(flat(lines)).toEqual([
      ['1563', 400, 0],
      ['1561', 600, 0],
      ['1331', 100, 0],
      ['331', 0, 1100],
    ]);
    expect(warnings).toEqual([]);
    expect(isBalanced(lines)).toBe(true);
  });

  it('ghép hết, lệch làm tròn trong 1đ: không để lại dòng lẻ ở tài khoản quy tắc', () => {
    const { lines } = buildPosting(
      source({ itemLines: [{ accountId: '1563', amount: 999.5 }] }),
      [purchase],
      defaults,
    );
    expect(flat(lines)).toEqual([
      ['1563', 1000, 0],
      ['1331', 100, 0],
      ['331', 0, 1100],
    ]);
  });

  it('mã hàng chưa có tài khoản: phần đó theo quy tắc và có cảnh báo', () => {
    const { lines, warnings } = buildPosting(
      source({ itemLines: [{ accountId: null, amount: 1000 }] }),
      [purchase],
      defaults,
    );
    expect(flat(lines)[0]).toEqual(['1561', 1000, 0]);
    expect(warnings).toContain('ITEM_ACCOUNT_MISSING');
  });

  it('hóa đơn bán tách ở vế Có, số ghép vượt tiền hàng thì bị chặn ở tiền hàng', () => {
    const { lines } = buildPosting(
      source({
        direction: 'OUT',
        classificationCode: null,
        itemLines: [{ accountId: '5111', amount: 5000 }],
      }),
      [
        {
          id: 'r2',
          direction: 'OUT',
          classificationCode: '*',
          lines: [
            line('DEBIT', '131'),
            line('CREDIT', '5113', 'PRE_VAT'),
            line('CREDIT', '3331', 'VAT'),
          ],
        },
      ],
      defaults,
    );
    expect(flat(lines)).toEqual([
      ['131', 1100, 0],
      ['5111', 0, 1000],
      ['3331', 0, 100],
    ]);
  });

  it('giữ cảnh báo của adapter và đổi dấu vân tay khi ghép thêm dòng', () => {
    const matched = source({
      warnings: ['BRANCH_MISMATCH'],
      itemLines: [{ accountId: '1563', amount: 300 }],
    });
    expect(buildPosting(matched, [purchase], defaults).warnings).toEqual([
      'BRANCH_MISMATCH',
    ]);
    expect(fingerprintSource(matched)).not.toBe(fingerprintSource(source()));
    expect(fingerprintSource(source({ itemLines: [] }))).toBe(
      fingerprintSource(source()),
    );
  });
});

describe('buildPosting: cờ hóa đơn từng dòng và tài khoản tổng hợp', () => {
  const stock = (flag: 0 | 1) =>
    source({
      scope: 'STOCK',
      sourceType: 'STOCK_ISSUE',
      lines: [
        { side: 'DEBIT', accountId: '632', amount: 160, invoiceFlag: flag },
        { side: 'CREDIT', accountId: '156', amount: 160, invoiceFlag: 0 },
      ],
    });

  it('mua không hóa đơn, bán có hóa đơn: hai vế khác cờ', () => {
    const { lines } = buildPosting(stock(1), [], defaults);
    expect(lines.map((l) => [l.accountId, l.invoiceFlag])).toEqual([
      ['632', 1],
      ['156', 0],
    ]);
  });

  it('đổi cờ của dòng chỉ đổi dấu vân tay có chiều', () => {
    expect(fingerprintSource(stock(1))).toBe(fingerprintSource(stock(0)));
    expect(fingerprintSource(stock(1), true)).not.toBe(
      fingerprintSource(stock(0), true),
    );
  });

  it('dòng ở tài khoản tổng hợp thì cảnh báo PARENT_ACCOUNT', () => {
    const withParent = { ...defaults, parentAccountIds: ['156'] };
    const { lines, warnings } = buildPosting(stock(0), [], withParent);
    expect(warnings).toEqual(['PARENT_ACCOUNT']);
    expect(touchesParentAccount(lines, withParent)).toBe(true);
    expect(touchesParentAccount(lines, defaults)).toBe(false);
  });
});

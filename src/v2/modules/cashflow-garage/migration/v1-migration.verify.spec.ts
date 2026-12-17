import {
  compareCaseSettled,
  compareTotals,
  toCsv,
} from './v1-migration.verify';

describe('compareTotals', () => {
  it('khớp số phiếu và tiền theo loại/trạng thái, báo dòng thiếu một bên', () => {
    const out = compareTotals(
      [
        { type: 'RECEIPT', status: 'PAID', n: 2, amount: '300.00' },
        { type: 'PAYMENT', status: 'PAID', n: 1, amount: '50' },
      ],
      [
        { type: 'RECEIPT', status: 'PAID', n: 2, amount: '300' },
        { type: 'RECEIPT', status: 'EXPECTED', n: 1, amount: '10' },
      ],
    );
    expect(out).toEqual([
      {
        type: 'PAYMENT',
        status: 'PAID',
        v1Count: 1,
        v2Count: 0,
        v1Amount: 50,
        v2Amount: 0,
        ok: false,
      },
      {
        type: 'RECEIPT',
        status: 'EXPECTED',
        v1Count: 0,
        v2Count: 1,
        v1Amount: 0,
        v2Amount: 10,
        ok: false,
      },
      {
        type: 'RECEIPT',
        status: 'PAID',
        v1Count: 2,
        v2Count: 2,
        v1Amount: 300,
        v2Amount: 300,
        ok: true,
      },
    ]);
  });
});

describe('compareCaseSettled', () => {
  const v1 = (over = {}) => ({
    case_id: 'c1',
    case_code: 'GR-1',
    kh: '100',
    bh: null,
    paid: null,
    ...over,
  });
  const v2 = (over = {}) => ({
    ...v1(),
    receivable_balance: '0',
    payable_lines: 1,
    ...over,
  });

  it('khớp thì không báo', () => {
    expect(
      compareCaseSettled([v1({ kh: '100.00', paid: '0' })], [v2()]),
    ).toEqual([]);
  });

  it('V2 không có dòng nợ: KHONG_THEO_DOI_NO, mã lấy từ V1', () => {
    expect(compareCaseSettled([v1({ case_code: 'GR-9' })], [])).toEqual([
      expect.objectContaining({
        caseCode: 'GR-9',
        v1: 100,
        v2: 0,
        reason: 'KHONG_THEO_DOI_NO',
      }),
    ]);
  });

  it('tổng thu khớp nhưng chia KH/BH khác: CHIA_KH_BH', () => {
    const out = compareCaseSettled(
      [v1({ kh: '100', bh: '50' })],
      [v2({ kh: '80', bh: '70' })],
    );
    expect(out.map((r) => [r.field, r.diff, r.reason])).toEqual([
      ['kh', -20, 'CHIA_KH_BH'],
      ['bh', 20, 'CHIA_KH_BH'],
    ]);
  });

  it('phiếu chi không có dòng phải trả: KHONG_CO_PHAI_TRA', () => {
    const out = compareCaseSettled(
      [v1({ paid: '30' })],
      [v2({ paid: null, payable_lines: 0 })],
    );
    expect(out).toEqual([
      expect.objectContaining({ field: 'paid', reason: 'KHONG_CO_PHAI_TRA' }),
    ]);
  });

  it('thu dư, trừ thêm, trừ thiếu', () => {
    expect(
      compareCaseSettled(
        [v1()],
        [v2({ kh: '120', receivable_balance: '-20' })],
      )[0].reason,
    ).toBe('THU_DU');
    expect(compareCaseSettled([v1()], [v2({ kh: '120' })])[0].reason).toBe(
      'V2_TRU_THEM',
    );
    expect(compareCaseSettled([v1()], [v2({ kh: '90' })])[0].reason).toBe(
      'V2_TRU_THIEU',
    );
    expect(
      compareCaseSettled([v1({ paid: '30' })], [v2({ paid: '10' })])[0],
    ).toMatchObject({ field: 'paid', diff: -20, reason: 'V2_TRU_THIEU' });
  });
});

describe('toCsv', () => {
  it('bọc ô có dấu phẩy, ngoặc kép', () => {
    expect(toCsv([{ a: 'x,y', b: 'say "hi"', c: null }])).toBe(
      'a,b,c\n"x,y","say ""hi""",',
    );
    expect(toCsv([])).toBe('');
  });
});

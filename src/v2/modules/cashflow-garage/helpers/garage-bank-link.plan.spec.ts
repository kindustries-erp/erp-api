import {
  planBankLink,
  type LinkFacts,
  type LinkTarget,
  type VoucherFact,
} from './garage-bank-link.plan';

const BANK = 'bank-1';
const target = (mode: LinkTarget['mode']): LinkTarget => ({
  caseCode: 'GR-1',
  invoiceNo: '100',
  invoiceTotal: 1000,
  bankTxnId: BANK,
  bankAmount: 1000,
  mode,
  voucherCode: 'V1',
  payerType: 'BH',
});
const voucher = (o: Partial<VoucherFact> = {}): VoucherFact => ({
  id: 'v1',
  voucherCode: 'V1',
  voucherType: 'RECEIPT',
  status: 'PAID',
  amount: 1000,
  caseCode: 'GR-1',
  erpBankTransactionId: null,
  ...o,
});
const facts = (o: Partial<LinkFacts> = {}): LinkFacts => ({
  voucher: voucher(),
  bank: { id: BANK, creditAmount: 1000, usedByOthers: 0, netoffTotal: 0 },
  invoice: { id: 'i1', total: 1000, netoffTotal: 0, netoffForBank: 0 },
  paidReceiptForBank: null,
  openBalance: 5000,
  ...o,
});
const kinds = (p: ReturnType<typeof planBankLink>) =>
  p.steps.map((s) => s.kind);

describe('planBankLink', () => {
  it('bankRowAmount: dòng sao kê dùng chung nhiều HĐ, bankAmount nhỏ hơn dòng sao kê', () => {
    const t = {
      ...target('LINK_EXISTING'),
      bankAmount: 400,
      invoiceTotal: 400,
      bankRowAmount: 1000,
    };
    const p = planBankLink(
      t,
      facts({
        voucher: voucher({ amount: 400 }),
        invoice: { id: 'i1', total: 400, netoffTotal: 0, netoffForBank: 0 },
      }),
    );
    expect(p.errors).toEqual([]);
    expect(kinds(p)).toEqual(['LINK_BANK', 'NETOFF']);
  });

  it('bankRowAmount: chặn khi dòng sao kê thật khác bankRowAmount', () => {
    const t = {
      ...target('LINK_EXISTING'),
      bankAmount: 400,
      invoiceTotal: 400,
      bankRowAmount: 1500,
    };
    const p = planBankLink(
      t,
      facts({
        voucher: voucher({ amount: 400 }),
        invoice: { id: 'i1', total: 400, netoffTotal: 0, netoffForBank: 0 },
      }),
    );
    expect(p.errors.length).toBeGreaterThan(0);
  });

  it('LINK_EXISTING: gắn sao kê rồi cấn trừ', () => {
    const p = planBankLink(target('LINK_EXISTING'), facts());
    expect(p.errors).toEqual([]);
    expect(kinds(p)).toEqual(['LINK_BANK', 'NETOFF']);
  });

  it('CONVERT_EXPECTED: đổi sang PAID, gắn, cấn trừ', () => {
    const p = planBankLink(
      target('CONVERT_EXPECTED'),
      facts({ voucher: voucher({ status: 'EXPECTED' }) }),
    );
    expect(p.errors).toEqual([]);
    expect(kinds(p)).toEqual(['CONVERT_EXPECTED', 'LINK_BANK', 'NETOFF']);
  });

  it('SPLIT_EXPECTED: giảm dự thu, tạo phiếu thu, gắn, cấn trừ', () => {
    const p = planBankLink(
      target('SPLIT_EXPECTED'),
      facts({ voucher: voucher({ status: 'EXPECTED', amount: 1500 }) }),
    );
    expect(p.errors).toEqual([]);
    expect(p.steps[0]).toEqual({
      kind: 'REDUCE_EXPECTED',
      voucherId: 'v1',
      newAmount: 500,
    });
    expect(kinds(p)).toEqual([
      'REDUCE_EXPECTED',
      'CREATE_PAID_RECEIPT',
      'LINK_BANK',
      'NETOFF',
    ]);
  });

  it('SPLIT_EXPECTED: chặn khi số dư phải thu nhỏ hơn số thu', () => {
    const p = planBankLink(
      target('SPLIT_EXPECTED'),
      facts({
        voucher: voucher({ status: 'EXPECTED', amount: 1500 }),
        openBalance: 200,
      }),
    );
    expect(p.errors.join()).toContain('Số dư phải thu');
  });

  it('chặn giao dịch sao kê đã dùng bởi phiếu khác', () => {
    const p = planBankLink(
      target('LINK_EXISTING'),
      facts({
        bank: { id: BANK, creditAmount: 1000, usedByOthers: 1, netoffTotal: 0 },
      }),
    );
    expect(p.errors.join()).toContain('đã gắn phiếu hoặc settlement khác');
    expect(p.steps).toEqual([]);
  });

  it('chặn cấn trừ khi HĐ đã hết chỗ', () => {
    const p = planBankLink(
      target('LINK_EXISTING'),
      facts({
        invoice: { id: 'i1', total: 1000, netoffTotal: 1000, netoffForBank: 0 },
      }),
    );
    expect(p.errors.join()).toContain('đã cấn trừ hết');
  });

  it('cấn trừ không vượt phần còn lại của HĐ', () => {
    const p = planBankLink(
      target('LINK_EXISTING'),
      facts({
        invoice: { id: 'i1', total: 1000, netoffTotal: 400, netoffForBank: 0 },
      }),
    );
    expect(p.steps.find((s) => s.kind === 'NETOFF')).toEqual({
      kind: 'NETOFF',
      amount: 600,
    });
  });

  it('chặn sai số tiền sao kê hoặc sai phiếu dịch vụ', () => {
    expect(
      planBankLink(
        target('LINK_EXISTING'),
        facts({
          bank: {
            id: BANK,
            creditAmount: 999,
            usedByOthers: 0,
            netoffTotal: 0,
          },
        }),
      ).errors,
    ).not.toEqual([]);
    expect(
      planBankLink(
        target('LINK_EXISTING'),
        facts({ voucher: voucher({ caseCode: 'GR-2' }) }),
      ).errors,
    ).not.toEqual([]);
  });

  it('idempotent: đã gắn và đã cấn trừ thì không còn bước (LINK_EXISTING)', () => {
    const p = planBankLink(
      target('LINK_EXISTING'),
      facts({
        voucher: voucher({ erpBankTransactionId: BANK }),
        invoice: {
          id: 'i1',
          total: 1000,
          netoffTotal: 1000,
          netoffForBank: 1000,
        },
        bank: {
          id: BANK,
          creditAmount: 1000,
          usedByOthers: 0,
          netoffTotal: 1000,
        },
      }),
    );
    expect(p.done).toBe(true);
  });

  it('idempotent: SPLIT đã có phiếu thu gắn sao kê và cấn trừ thì xong', () => {
    const paid = voucher({ id: 'v2', erpBankTransactionId: BANK });
    const p = planBankLink(
      target('SPLIT_EXPECTED'),
      facts({
        voucher: voucher({ status: 'EXPECTED', amount: 500 }),
        paidReceiptForBank: paid,
        invoice: {
          id: 'i1',
          total: 1000,
          netoffTotal: 1000,
          netoffForBank: 1000,
        },
        bank: {
          id: BANK,
          creditAmount: 1000,
          usedByOthers: 0,
          netoffTotal: 1000,
        },
      }),
    );
    expect(p.errors).toEqual([]);
    expect(p.done).toBe(true);
  });
  it('LINK_EXISTING: phiếu đã gắn đúng sao kê, HĐ chưa cấn trừ thì chỉ còn bước NETOFF', () => {
    const p = planBankLink(
      target('LINK_EXISTING'),
      facts({ voucher: voucher({ erpBankTransactionId: BANK }) }),
    );
    expect(p.errors).toEqual([]);
    expect(kinds(p)).toEqual(['NETOFF']);
  });

  it('chặn cấn trừ khi sao kê đã cấn trừ hết cho HĐ khác', () => {
    const p = planBankLink(
      target('LINK_EXISTING'),
      facts({
        voucher: voucher({ erpBankTransactionId: BANK }),
        bank: {
          id: BANK,
          creditAmount: 1000,
          usedByOthers: 0,
          netoffTotal: 1000,
        },
      }),
    );
    expect(p.errors.join()).toContain('đã cấn trừ hết');
  });

  describe('NEW_RECEIPT', () => {
    it('tạo dự thu, gắn sao kê, chuyển PAID rồi cấn trừ', () => {
      const p = planBankLink(
        target('NEW_RECEIPT'),
        facts({ voucher: null, openBalance: 0 }),
      );
      expect(p.errors).toEqual([]);
      expect(kinds(p)).toEqual([
        'CREATE_EXPECTED_RECEIPT',
        'LINK_BANK',
        'MARK_PAID',
        'NETOFF',
      ]);
    });

    it('chạy lại: đã có phiếu PAID gắn đúng sao kê thì chỉ còn cấn trừ', () => {
      const p = planBankLink(
        target('NEW_RECEIPT'),
        facts({
          voucher: null,
          paidReceiptForBank: voucher({ erpBankTransactionId: BANK }),
        }),
      );
      expect(p.errors).toEqual([]);
      expect(kinds(p)).toEqual(['NETOFF']);
    });
  });
});

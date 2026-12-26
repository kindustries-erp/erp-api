import { diagnoseCase } from './diagnosis.rules';
import type {
  DiagnosisBankLine,
  DiagnosisInput,
  DiagnosisReceipt,
} from './diagnosis.types';

const line = (over: Partial<DiagnosisBankLine>): DiagnosisBankLine => ({
  id: 'l1',
  code: 'BNK-1',
  sourceType: 'BANK',
  bankAccountId: null,
  date: '2026-10-20',
  amount: 3_500_000,
  senderName: 'PHAM VAN TAN\rVIB',
  description: 'thanh toan xe bao hiem 50E95703',
  isInternal: false,
  usedByOthers: 0,
  usedByCaseCodes: [],
  receiptCodes: [],
  confirmation: null,
  ...over,
});
const receipt = (over: Partial<DiagnosisReceipt>): DiagnosisReceipt => ({
  id: 'r1',
  code: 'PT-1',
  party: 'CUSTOMER',
  date: '2026-10-20',
  amount: 3_500_000,
  method: 'Chuyển khoản',
  unallocated: 0,
  linkedLineId: null,
  ...over,
});
/** Phiếu thật GR-PDV2610-0044: khách thiếu 148.700, bảo hiểm đủ. */
const input = (over: Partial<DiagnosisInput> = {}): DiagnosisInput => ({
  case: {
    id: 'c1',
    code: 'GR-PDV2610-0044',
    plate: '50E95703',
    customerName: 'PHẠM VĂN TÂN',
    insurerName: 'BẢO HIỂM BẢO LONG',
    issuedDate: '2026-10-23',
    completedDate: '2026-10-23',
    total: 5_297_400,
    hasVatInvoice: true,
  },
  debts: [
    {
      party: 'CUSTOMER',
      expected: 3_648_700,
      paid: 3_500_000,
      outstanding: 148_700,
    },
    {
      party: 'INSURER',
      expected: 1_648_700,
      paid: 1_648_700,
      outstanding: 0,
    },
  ],
  invoices: [
    { id: 'i1', invoiceNo: '1966', total: 3_648_700 },
    { id: 'i2', invoiceNo: '1967', total: 1_648_700 },
  ].map((i) => ({
    ...i,
    source: 'V2' as const,
    serialNo: 'C26TGA',
    invoiceDate: '2026-10-26',
    buyerName: null,
  })),
  receipts: [
    receipt({}),
    receipt({
      id: 'r2',
      party: 'INSURER',
      date: '2026-11-26',
      amount: 1_648_700,
      linkedLineId: 'l2',
    }),
  ],
  bankLines: [
    line({}),
    line({
      id: 'l2',
      date: '2026-11-26',
      amount: 1_648_700,
      senderName: 'TCT CP BAO HIEM BAO LONG',
      description: 'CHI BOI THUONG HS 50E95703',
    }),
  ],
  ...over,
});
/** Phiếu chỉ có phần khách, chưa thu đồng nào. */
const unpaid = (total: number, bankLines: DiagnosisBankLine[]) => {
  const base = input();
  return input({
    case: { ...base.case, total },
    debts: [
      { party: 'CUSTOMER', expected: total, paid: 0, outstanding: total },
    ],
    invoices: [{ ...base.invoices[0], total }],
    receipts: [],
    bankLines,
  });
};
const customerOf = (i: DiagnosisInput) => diagnoseCase(i).parties[0];

describe('diagnoseCase', () => {
  it('khách trả thiếu, bảo hiểm trả đủ', () => {
    const d = diagnoseCase(input());
    expect(d.invoice.status).toBe('OK');
    expect(d.outstanding).toBe(148_700);
    const [customer, insurer] = d.parties;
    expect(customer).toMatchObject({
      verdict: 'UNDERPAID_NO_EVIDENCE',
      difference: 148_700,
      candidates: [],
    });
    expect(customer.receipts[0].evidence).toBe('MATCHED');
    expect(insurer.verdict).toBe('PAID');
    expect(insurer.receipts[0].evidence).toBe('LINKED');
  });

  it('hóa đơn lệch thì báo ngay và dừng', () => {
    const base = input();
    const d = diagnoseCase(input({ invoices: [base.invoices[0]] }));
    expect(d.invoice).toMatchObject({
      status: 'MISMATCH',
      difference: -1_648_700,
    });
    expect(d.parties.every((p) => p.verdict === 'NOT_CHECKED')).toBe(true);
    expect(d.parties[0].receipts).toEqual([]);
  });

  it('phiếu thu đã gắn sao kê thì chỉ còn báo thiếu tiền', () => {
    const p = customerOf(
      input({ receipts: [receipt({ linkedLineId: 'l1' })] }),
    );
    expect(p.verdict).toBe('UNDERPAID');
    expect(p.receipts[0].evidence).toBe('LINKED');
  });

  it('thu đủ nhưng phiếu thu chưa gắn sao kê thì chưa coi là xong', () => {
    const base = input();
    const paid = { ...base.debts[1], party: 'CUSTOMER' as const };
    const p = customerOf(
      input({
        debts: [paid],
        receipts: [receipt({ amount: 1_648_700, date: '2026-11-26' })],
      }),
    );
    expect(p.receipts[0].evidence).toBe('MATCHED');
    expect(p.verdict).toBe('PAID_NO_EVIDENCE');
  });

  it('phải xuất hóa đơn mà chưa có thì dừng', () => {
    const d = diagnoseCase(input({ invoices: [] }));
    expect(d.invoice.status).toBe('MISSING');
    expect(d.parties[0].verdict).toBe('NOT_CHECKED');
  });

  describe('phiếu không xuất hóa đơn: chỉ xét phiếu thu', () => {
    const noInvoice = (paid: number, receipts: DiagnosisReceipt[]) => {
      const base = input();
      return customerOf(
        input({
          case: { ...base.case, total: 1_000_000, hasVatInvoice: false },
          debts: [
            {
              party: 'CUSTOMER',
              expected: 1_000_000,
              paid,
              outstanding: Math.max(0, 1_000_000 - paid),
            },
          ],
          invoices: [],
          receipts,
        }),
      );
    };

    it.each([
      ['chưa thu', 0, 'UNPAID', 1_000_000],
      ['thu thiếu', 400_000, 'UNDERPAID', 600_000],
      ['thu đủ', 1_000_000, 'PAID', 0],
      ['thu dư', 1_200_000, 'OVERPAID', -200_000],
    ])('%s', (_n, paid, verdict, difference) => {
      const p = noInvoice(
        paid,
        paid ? [receipt({ amount: paid, method: 'Tiền mặt' })] : [],
      );
      expect(p).toMatchObject({ verdict, difference, candidates: [] });
      expect(p.receipts.every((r) => r.evidence === 'NOT_REQUIRED')).toBe(true);
      expect(p.receipts.every((r) => r.bankLine === null)).toBe(true);
    });

    it('không dò sao kê dù có dòng đúng biển số', () => {
      expect(noInvoice(0, [])).toMatchObject({ foundAmount: 0 });
    });
  });

  it('phiếu thu không có dòng sao kê nào khớp', () => {
    const p = customerOf(input({ bankLines: [] }));
    expect(p.verdict).toBe('UNDERPAID_NO_EVIDENCE');
    expect(p.receipts[0].evidence).toBe('NONE');
  });

  it('chưa ghi nhận khoản nào', () => {
    expect(customerOf(unpaid(1_000_000, [])).verdict).toBe('UNPAID');
  });

  it('khách chuyển hai lần, cộng lại vừa đủ', () => {
    const p = customerOf(
      unpaid(12_158_748, [
        line({ amount: 5_000_000 }),
        line({ id: 'l2', amount: 7_158_748 }),
      ]),
    );
    expect(p).toMatchObject({ verdict: 'MONEY_FOUND_EXACT', difference: 0 });
    expect(p.candidates).toHaveLength(2);
  });

  it.each([
    ['thiếu', 900_000, 'MONEY_FOUND_LESS', 100_000],
    ['dư', 1_200_000, 'MONEY_FOUND_MORE', -200_000],
  ])(
    'khách chuyển %s, tìm theo tên tài khoản gửi',
    (_n, amount, verdict, difference) => {
      const p = customerOf(
        unpaid(1_000_000, [line({ amount, description: 'chuyen tien' })]),
      );
      expect(p).toMatchObject({ verdict, difference });
      expect(p.candidates[0]).toMatchObject({
        strength: 'LIKELY',
        signals: ['NAME'],
      });
    },
  );

  it('đúng tên nhưng ghi biển số khác: chỉ gợi ý, không tính vào tiền tìm thấy', () => {
    const p = customerOf(
      unpaid(1_000_000, [line({ description: 'sua xe 47A - 94851' })]),
    );
    expect(p).toMatchObject({ verdict: 'UNPAID', foundAmount: 0 });
    expect(p.candidates[0].strength).toBe('POSSIBLE');
  });

  it('người dùng xác nhận dòng gợi ý thì dòng đó được tính', () => {
    const p = customerOf(
      unpaid(1_000_000, [
        line({
          amount: 1_000_000,
          senderName: 'NGUOI NHA',
          description: 'ck',
          confirmation: {
            id: 'f1',
            party: 'CUSTOMER',
            byName: 'a@b.c',
            at: '2026-12-24T00:00:00.000Z',
          },
        }),
      ]),
    );
    expect(p.verdict).toBe('MONEY_FOUND_EXACT');
  });

  it('bỏ dòng chuyển nội bộ và dòng đã dùng hết cho phiếu khác', () => {
    const p = customerOf(
      unpaid(3_500_000, [
        line({ isInternal: true }),
        line({ id: 'l2', usedByOthers: 3_500_000, usedByCaseCodes: ['X'] }),
      ]),
    );
    expect(p).toMatchObject({ verdict: 'UNPAID', candidates: [] });
  });

  it('tiền bảo hiểm không tính cho phần khách', () => {
    const base = input();
    const p = customerOf(
      input({
        bankLines: [
          base.bankLines[0],
          line({
            id: 'l9',
            amount: 900_000,
            senderName: 'TK TG CHUYEN TIEN THEO LO',
          }),
        ],
      }),
    );
    expect(p.candidates).toEqual([]);
  });

  it('một dòng sao kê không làm bằng chứng quá số tiền của nó', () => {
    const p = customerOf(
      input({ receipts: [receipt({}), receipt({ id: 'r3', code: 'PT-3' })] }),
    );
    expect(p.receipts.map((r) => r.evidence)).toEqual(['MATCHED', 'NONE']);
  });
});

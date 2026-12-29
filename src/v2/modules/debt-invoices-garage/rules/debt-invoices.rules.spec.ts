import {
  crossStatements,
  type DebtForInvoice,
  debtInvoiceBlockedReason,
  debtInvoiceStatus,
  type LinkedInvoiceForMatch,
  suggestDebtInvoices,
} from './debt-invoices.rules';

const debt = (over: Partial<DebtForInvoice> = {}): DebtForInvoice => ({
  id: 'd1',
  direction: 'RECEIVABLE',
  partyType: 'CUSTOMER',
  partyKey: '',
  originalAmount: 10_000_000,
  active: true,
  ...over,
});
const status = (
  over: Partial<DebtForInvoice>,
  invoicedAmount: number,
  opts: { hasInactiveInvoice?: boolean; issuesInvoice?: boolean } = {},
) =>
  debtInvoiceStatus({
    debt: debt(over),
    invoicedAmount,
    hasInactiveInvoice: false,
    issuesInvoice: true,
    ...opts,
  });

describe('debtInvoiceStatus', () => {
  it('đủ, thiếu một phần, chưa có', () => {
    expect(status({}, 10_000_000)).toMatchObject({
      status: 'FULL',
      missingAmount: 0,
      canAllocate: false,
    });
    expect(status({}, 9_999_999).status).toBe('FULL');
    expect(status({}, 6_000_000)).toMatchObject({
      status: 'PARTIAL',
      missingAmount: 4_000_000,
      canAllocate: true,
    });
    expect(status({}, 0).status).toBe('NONE');
  });

  it('phiếu không xuất hóa đơn chỉ áp cho khoản thu chưa cấn', () => {
    const off = { issuesInvoice: false };
    expect(status({}, 0, off).status).toBe('NOT_ISSUED');
    expect(status({}, 1_000, off).status).toBe('PARTIAL');
    expect(
      status(
        { direction: 'PAYABLE', partyType: 'SUPPLIER', partyKey: 'NCC1' },
        0,
        off,
      ).status,
    ).toBe('NONE');
  });

  it('cần xem lại: hóa đơn hết hiệu lực, khoản giảm tiền, khoản hết hiệu lực', () => {
    expect(status({}, 5, { hasInactiveInvoice: true })).toMatchObject({
      status: 'REVIEW',
      reviewReasons: ['INVOICE_INACTIVE'],
    });
    expect(status({}, 10_000_002).reviewReasons).toEqual(['OVER_ALLOCATED']);
    expect(status({ active: false }, 5)).toMatchObject({
      status: 'REVIEW',
      reviewReasons: ['DEBT_INACTIVE'],
      canAllocate: false,
    });
  });

  it('vật tư kho và hoa hồng không cấn', () => {
    const payable = { direction: 'PAYABLE' as const };
    expect(status({ ...payable, partyType: 'SUPPLIER' }, 0)).toMatchObject({
      status: 'STOCK',
      canAllocate: false,
    });
    expect(
      status({ ...payable, partyType: 'COMMISSION_BROKER' }, 0),
    ).toMatchObject({ status: 'COMMISSION', canAllocate: false });
  });

  it('khoản nợ hết hiệu lực bị chặn kèm lời chỉ cách xử lý', () => {
    expect(debtInvoiceBlockedReason(debt())).toBeNull();
    expect(debtInvoiceBlockedReason(debt({ active: false }))).toContain(
      'gắn hóa đơn đầu ra',
    );
  });
});

describe('suggestDebtInvoices', () => {
  const invoice = (
    invoiceId: string,
    remaining: number,
    direction: 'RECEIVABLE' | 'PAYABLE' = 'RECEIVABLE',
  ): LinkedInvoiceForMatch => ({
    invoiceId,
    remaining,
    direction,
    code: invoiceId,
    issueDate: null,
    partnerName: null,
  });
  const line = (
    debtId: string,
    missingAmount: number,
    direction: 'RECEIVABLE' | 'PAYABLE' = 'RECEIVABLE',
  ) => ({ debtId, missingAmount, direction, canAllocate: true });

  it('khớp đúng một khoản, lệch tối đa 1 đồng và không vượt', () => {
    expect(
      suggestDebtInvoices(
        [invoice('i1', 3_500_001), invoice('i2', 9)],
        [line('kh', 3_500_000), line('bh', 10_000_000)],
      ),
    ).toMatchObject([{ debtId: 'kh', invoiceId: 'i1', amount: 3_500_000 }]);
  });

  it('khách và bảo hiểm trùng số tiền thì không đề xuất', () => {
    expect(
      suggestDebtInvoices([invoice('i1', 5)], [line('kh', 5), line('bh', 5)]),
    ).toEqual([]);
  });

  it('hai hóa đơn cùng khớp một khoản thì không đề xuất', () => {
    expect(
      suggestDebtInvoices([invoice('a', 5), invoice('b', 5)], [line('kh', 5)]),
    ).toEqual([]);
  });

  it('không ghép sai chiều hay vào khoản không cấn được', () => {
    expect(
      suggestDebtInvoices([invoice('a', 5)], [line('ncc', 5, 'PAYABLE')]),
    ).toEqual([]);
    expect(
      suggestDebtInvoices(
        [invoice('a', 5)],
        [{ ...line('kh', 5), canAllocate: false }],
      ),
    ).toEqual([]);
  });
});

describe('crossStatements', () => {
  const statement = {
    debtId: 'bh',
    statementCode: 'BNK-1',
    invoiceId: 'i1',
    invoiceCode: 'HD-1',
  };

  it('tiền bảo hiểm cấn vào hóa đơn của khách thì cảnh báo ở khoản bảo hiểm', () => {
    const owned = [{ debtId: 'kh', invoiceId: 'i1' }];
    expect(crossStatements('bh', [statement], owned)).toEqual([
      {
        statementCode: 'BNK-1',
        invoiceId: 'i1',
        invoiceCode: 'HD-1',
        otherDebtId: 'kh',
      },
    ]);
    expect(crossStatements('kh', [statement], owned)).toEqual([]);
  });

  it('hóa đơn chưa cấn, hoặc chia cho cả hai khoản, thì không cảnh báo', () => {
    expect(crossStatements('bh', [statement], [])).toEqual([]);
    expect(
      crossStatements(
        'bh',
        [statement],
        [
          { debtId: 'kh', invoiceId: 'i1' },
          { debtId: 'bh', invoiceId: 'i1' },
        ],
      ),
    ).toEqual([]);
  });
});

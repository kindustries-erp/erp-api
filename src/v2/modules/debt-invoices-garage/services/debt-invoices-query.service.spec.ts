import { NotFoundException } from '@nestjs/common';

import {
  caseIssuesInvoice,
  DebtInvoicesQueryService,
} from './debt-invoices-query.service';

const CALLER = { branchId: undefined, strictBranchId: undefined };
const debt = (id: string, over: object = {}) => ({
  id,
  direction: 'RECEIVABLE',
  partyType: 'CUSTOMER',
  partyKey: '',
  partyCode: 'KH1',
  partyName: 'Khách A',
  originalAmount: 4_000_000,
  settledAmount: 0,
  active: true,
  ...over,
});
const allocation = (debtId: string, amount: number, over: object = {}) => ({
  allocationId: `a-${debtId}`,
  debtId,
  amount,
  issueDate: '2026-07-01',
  partnerName: 'Khách A',
  id: 'i1',
  code: 'C26-1',
  total_amount: '4000000',
  tax_invoice_status: 1,
  is_deleted: false,
  original_code: null,
  original_found: false,
  ...over,
});

function setup(
  data: {
    debts?: unknown[];
    allocations?: unknown[];
    statements?: unknown[];
    linked?: unknown[];
    candidates?: unknown[];
    owner?: object;
  } = {},
) {
  const query = jest.fn((sql: string, _params?: unknown[]) => {
    if (sql.includes('LIMIT $8')) return Promise.resolve(data.candidates ?? []);
    if (sql.includes('debt_allocations_garage')) {
      return Promise.resolve(data.statements ?? []);
    }
    if (sql.includes('l.case_id = $1'))
      return Promise.resolve(data.linked ?? []);
    if (sql.includes('al.source_id')) {
      return Promise.resolve(data.allocations ?? []);
    }
    if (sql.includes('AS "caseId"')) return Promise.resolve([{ caseId: 'c1' }]);
    return Promise.resolve(data.debts ?? []);
  });
  const owner = {
    classification: 'MAIN',
    excludeFromDebt: false,
    quoteDetail: { hasVatInvoice: true },
    ...data.owner,
  };
  const cases = { findOwned: jest.fn(() => Promise.resolve(owner)) };
  const service = new DebtInvoicesQueryService(
    { manager: { query } } as never,
    cases as never,
  );
  return { service, query, cases };
}

describe('DebtInvoicesQueryService', () => {
  it('gộp hóa đơn theo khoản, đề xuất hóa đơn đã gắn khớp số còn thiếu', async () => {
    const { service } = setup({
      debts: [
        debt('kh'),
        debt('bh', { partyType: 'INSURER', originalAmount: 10_000_000 }),
      ],
      allocations: [allocation('kh', 4_000_000)],
      linked: [
        {
          invoiceId: 'i2',
          direction: 'RECEIVABLE',
          code: 'C26-2',
          issueDate: null,
          partnerName: null,
          remaining: 10_000_000,
        },
      ],
      statements: [
        {
          debtId: 'bh',
          statementCode: 'BNK-1',
          invoiceId: 'i1',
          invoiceCode: 'C26-1',
        },
      ],
    });
    const result = await service.forCase(CALLER, 'c1');
    expect(result.lines).toMatchObject([
      { debtId: 'kh', status: 'FULL', invoicedAmount: 4_000_000 },
      {
        debtId: 'bh',
        status: 'NONE',
        missingAmount: 10_000_000,
        crossStatements: [{ statementCode: 'BNK-1', otherDebtId: 'kh' }],
      },
    ]);
    expect(result.suggestions).toMatchObject([
      { debtId: 'bh', invoiceId: 'i2', amount: 10_000_000 },
    ]);
    expect(result.needsOutInvoice).toBe(false);
  });

  it('ẩn khoản bằng 0 và khoản hết hiệu lực, trừ khi còn hóa đơn đang cấn', async () => {
    const { service } = setup({
      debts: [
        debt('khong', { originalAmount: 0 }),
        debt('void', { active: false }),
        debt('voidCoHd', { active: false }),
      ],
      allocations: [allocation('voidCoHd', 5, { tax_invoice_status: 4 })],
      owner: { classification: 'OJ', excludeFromDebt: true },
    });
    const result = await service.forCase(CALLER, 'c1');
    expect(result.lines).toMatchObject([
      {
        debtId: 'voidCoHd',
        status: 'REVIEW',
        reviewReasons: ['INVOICE_INACTIVE', 'DEBT_INACTIVE'],
        allocations: [{ blockedReason: expect.stringContaining('thay thế') }],
      },
    ]);
    expect(result.needsOutInvoice).toBe(true);
  });

  it('ứng viên: đúng chiều, số còn thiếu, chi nhánh bắt buộc và phân trang', async () => {
    const { service, query } = setup({
      debts: [debt('kh')],
      candidates: [{ invoiceId: 'i9', code: 'C26-9', total: 41 }],
    });
    const result = await service.candidates(
      { branchId: 'b1', strictBranchId: 'b1' },
      'kh',
      { search: '1.234', page: 2 },
    );
    expect(result.items).toEqual([{ invoiceId: 'i9', code: 'C26-9' }]);
    expect(result.pagination).toEqual({
      page: 2,
      pageSize: 20,
      total: 41,
      totalPages: 3,
    });
    expect(query.mock.calls.at(-1)![1]).toEqual([
      'OUT',
      'c1',
      4_000_000,
      'Khách A',
      '%1.234%',
      '%1234%',
      'b1',
      20,
      20,
    ]);
  });

  it('khoản không cấn được thì không tìm hóa đơn', async () => {
    const { service, query } = setup({
      debts: [debt('kho', { direction: 'PAYABLE', partyType: 'SUPPLIER' })],
    });
    const result = await service.candidates(CALLER, 'kho', {});
    expect(result.items).toEqual([]);
    expect(query.mock.calls.some(([sql]) => sql.includes('LIMIT $8'))).toBe(
      false,
    );
  });

  it('phiếu ngoài chi nhánh thì không đọc gì thêm', async () => {
    const t = setup();
    t.cases.findOwned.mockRejectedValueOnce(new NotFoundException());
    await expect(t.service.forCase(CALLER, 'c1')).rejects.toThrow(
      NotFoundException,
    );
    expect(t.query).not.toHaveBeenCalled();
  });

  it('có xuất hóa đơn khi báo giá có thuế hoặc khách muốn xuất', () => {
    const quote = (v: object) => ({ quoteDetail: v }) as never;
    expect(caseIssuesInvoice(quote({ hasVatInvoice: true }))).toBe(true);
    expect(caseIssuesInvoice(quote({ wantsInvoice: true }))).toBe(true);
    expect(caseIssuesInvoice(quote({ hasVatInvoice: false }))).toBe(false);
    expect(caseIssuesInvoice({ quoteDetail: null } as never)).toBe(false);
  });
});

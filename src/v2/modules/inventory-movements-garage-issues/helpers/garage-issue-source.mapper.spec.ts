import {
  readIssuePending,
  toGarageIssueResponse,
  toGarageIssueSummary,
} from './garage-issue-source.mapper';

const issue = (patch: Record<string, unknown> = {}) =>
  ({
    id: 'i1',
    voucherNo: 'GSI-1',
    voucherDate: new Date('2026-12-22'),
    status: 'DRAFT',
    partnerName: null,
    branchId: null,
    totalAmount: '0',
    remarks: null,
    createdAt: new Date('2026-12-22'),
    sourceType: 'GARAGE_CASE',
    sourceId: 'c1',
    extraData: {
      pending: { reason: 'INSUFFICIENT_STOCK', itemCodes: ['PT-1', 2] },
    },
    ...patch,
  }) as never;

describe('garage-issue-source.mapper', () => {
  it('phiếu nháp: đọc lý do chờ và mã hàng dạng chuỗi', () => {
    expect(readIssuePending(issue())).toEqual({
      reason: 'INSUFFICIENT_STOCK',
      itemCodes: ['PT-1', '2'],
    });
  });

  it('phiếu đã ghi sổ, lý do lạ hoặc không có lý do: null', () => {
    expect(readIssuePending(issue({ status: 'POSTED' }))).toBeNull();
    expect(
      readIssuePending(issue({ extraData: { pending: { reason: 'KHAC' } } })),
    ).toBeNull();
    expect(readIssuePending(issue({ extraData: null }))).toBeNull();
  });

  it('thiếu danh sách mã thì trả mảng rỗng', () => {
    expect(
      readIssuePending(
        issue({ extraData: { pending: { reason: 'ITEM_NOT_IN_CATALOG' } } }),
      ),
    ).toEqual({ reason: 'ITEM_NOT_IN_CATALOG', itemCodes: [] });
  });

  it('DTO danh sách và chi tiết kèm nguồn, mã phiếu dịch vụ và lý do chờ', () => {
    const source = {
      sourceType: 'GARAGE_CASE',
      sourceId: 'c1',
      sourceCode: 'GR-PDV-1',
      pendingReason: 'INSUFFICIENT_STOCK',
      pendingItemCodes: ['PT-1', '2'],
    };
    expect(toGarageIssueSummary(issue(), 'GR-PDV-1')).toMatchObject({
      id: 'i1',
      ...source,
    });
    expect(toGarageIssueResponse(issue(), [], 'GR-PDV-1')).toMatchObject({
      ...source,
      lines: [],
    });
  });

  it('phiếu tạo tay: nguồn và lý do chờ đều trống', () => {
    const manual = issue({ sourceType: null, sourceId: null, extraData: {} });
    expect(toGarageIssueSummary(manual, null)).toMatchObject({
      sourceType: null,
      sourceId: null,
      sourceCode: null,
      pendingReason: null,
      pendingItemCodes: [],
    });
  });
});

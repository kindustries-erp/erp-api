import {
  toNetoffHistoryDto,
  toNetoffOpenInvoice,
} from './netoff-partner.mapper';

describe('netoff-partner.mapper', () => {
  it('hóa đơn còn nợ kèm số đề xuất', () => {
    expect(
      toNetoffOpenInvoice(
        {
          id: 'i1',
          code: null,
          issue_date: null,
          total_amount: '1000',
          remaining: '600',
        } as never,
        250,
      ),
    ).toEqual({
      invoiceId: 'i1',
      code: 'i1',
      issueDate: null,
      totalAmount: 1000,
      remaining: 600,
      proposed: 250,
    });
  });

  it('lịch sử: dòng chưa đảo thì reversedAt null', () => {
    expect(
      toNetoffHistoryDto({
        id: 'a1',
        target_id: 'i1',
        code: 'C-1',
        amount: '10',
        origin: 'V2',
        created_at: '2026-01-02T00:00:00Z',
        reversed_at: null,
      } as never),
    ).toMatchObject({ amount: 10, reversedAt: null, code: 'C-1' });
  });
});

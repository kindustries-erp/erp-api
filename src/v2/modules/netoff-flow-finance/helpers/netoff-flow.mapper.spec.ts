import {
  toNetoffAllocationDto,
  toNetoffOutcomeResponse,
  toNetoffSuggestions,
} from './netoff-flow.mapper';

const candidate = (id: string, remaining: number) => ({
  id,
  code: id,
  invoice_no: null,
  issue_date: '2026-01-01',
  total_amount: remaining,
  partner_name: null,
  remaining,
  partner_id: null,
  cash_direction: 'IN' as const,
});

describe('netoff-flow.mapper', () => {
  it('phân bổ: ép số, mã rơi về id đích', () => {
    expect(
      toNetoffAllocationDto({
        ...candidate('i1', 5),
        code: null,
        target_type: 'INVOICE',
        target_id: 'i1',
        amount: '400.00',
        origin: 'V2',
        note: null,
        created_at: '2026-01-02T00:00:00Z',
      }),
    ).toMatchObject({ code: 'i1', amount: 400, invoiceRemaining: 5 });
  });

  it('kết quả lệnh không trả trường nội bộ', () => {
    const response = toNetoffOutcomeResponse({
      created: [
        {
          id: 'a1',
          sourceId: 'v1',
          targetType: 'INVOICE',
          targetId: 'i1',
          amount: 1,
          idempotencyKey: 'k',
        },
      ],
      reversedIds: [],
      replayed: false,
      legacySynced: true,
      errors: [],
      sources: [],
      targets: [],
    } as never);
    expect(response.created[0]).not.toHaveProperty('idempotencyKey');
  });

  it('đang tìm thì giữ cả hóa đơn không có dấu hiệu, xếp sau', () => {
    const voucher = {
      amount: 500,
      direction: 'IN',
      date: '2026-01-02',
      description: '',
      partnerId: null,
    } as never;
    const rows = [candidate('xa', 9999999), candidate('khop', 500)];
    const searched = toNetoffSuggestions(voucher, rows, {
      searching: true,
      limit: 10,
    });
    expect(searched.map((s) => s.invoiceId)).toEqual(['khop', 'xa']);
    expect(
      toNetoffSuggestions(voucher, rows, { searching: true, limit: 1 }),
    ).toHaveLength(1);
  });
});

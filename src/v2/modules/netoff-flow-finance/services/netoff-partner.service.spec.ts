import type { DataSource } from 'typeorm';

import type { SuggestionVoucher } from '@/v2/core/cashflow-links-flow-core';

import { PARTNER_SQL, SOURCE_HISTORY_SQL } from '../helpers/netoff-partner.sql';
import type { NetoffFlowCommandService } from './netoff-flow-command.service';
import type { NetoffFlowQueryService } from './netoff-flow-query.service';
import { NetoffPartnerService } from './netoff-partner.service';

const voucher = {
  id: 'v1',
  direction: 'IN',
  partnerId: 'p1',
} as SuggestionVoucher;

const invoice = (
  id: string,
  date: string,
  remaining: number,
  netted = false,
) => ({
  id,
  code: `C26-${id}`,
  invoice_no: id,
  issue_date: date,
  total_amount: remaining,
  partner_name: 'A',
  remaining,
  netted_with_source: netted,
  open_total: 18_000_000,
  open_count: 3,
});

function setup(options: { taxCode?: string | null; blocked?: string } = {}) {
  const query = jest.fn(async (sql: string, _params?: unknown[]) => {
    if (sql === PARTNER_SQL) {
      const tax = options.taxCode === undefined ? '0101' : options.taxCode;
      return [{ id: 'p1', name: 'Cty A', tax_code: tax }];
    }
    if (sql.includes('other_code')) return [{ other_code: 'C26-99' }];
    if (sql.includes('AS unallocated')) return [{ unallocated: 2_000_000 }];
    return [
      invoice('1', '2026-01-01', 3_000_000, true),
      invoice('2', '2026-02-01', 5_000_000),
      invoice('3', '2026-03-01', 10_000_000),
    ];
  });
  const source = jest.fn(async () => ({
    remaining: 12_000_000,
    blockedReason: options.blocked ?? null,
  }));
  const service = new NetoffPartnerService(
    { query } as unknown as DataSource,
    { refresh: jest.fn() } as unknown as NetoffFlowCommandService,
    { source } as unknown as NetoffFlowQueryService,
  );
  return { service, query };
}

describe('NetoffPartnerService', () => {
  it('đề xuất rải từ hóa đơn cũ nhất, bỏ HĐ đã cấn với dòng này', async () => {
    const { service, query } = setup();
    const out = await service.overview(voucher);
    expect(out.items.map((i) => i.proposed)).toEqual([0, 5_000_000, 7_000_000]);
    expect(out.extraData).toEqual({
      partner: { id: 'p1', name: 'Cty A', taxCode: '0101' },
      openTotal: 18_000_000,
      openCount: 3,
      unallocated: 2_000_000,
      otherPartnerCodes: ['C26-99'],
    });
    const [sql, params] = query.mock.calls[1];
    expect(sql).toContain("i.direction = 'OUT'");
    expect(params).toEqual(['0101', 'v1']);
  });

  it('đối tác không có MST thì khớp theo tên và không tính tiền chưa phân bổ', async () => {
    const { service, query } = setup({ taxCode: null });
    const out = await service.overview(voucher);
    expect(query.mock.calls[1][1]).toEqual(['Cty A', 'v1']);
    expect(out.extraData.unallocated).toBeNull();
  });

  it('dòng bị chặn cấn trừ thì không đề xuất', async () => {
    const { service } = setup({ blocked: 'Khoản vay ngân hàng' });
    const out = await service.overview(voucher);
    expect(out.items.every((i) => i.proposed === 0)).toBe(true);
  });

  it('dòng chưa có đối tượng thì rỗng', async () => {
    const { service, query } = setup();
    const out = await service.overview({ ...voucher, partnerId: null });
    expect(out.items).toEqual([]);
    expect(out.extraData.partner).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it('lịch sử giữ cả phân bổ đã đảo kèm người làm', async () => {
    const query = jest.fn(async () => [
      {
        id: 'a1',
        target_id: 'i1',
        code: '',
        amount: '10',
        origin: 'NATIVE',
        created_at: '2026-12-01T00:00:00Z',
        reversed_at: '2026-12-02T00:00:00Z',
        reverse_reason: 'nhầm',
        created_by_name: 'An',
        reversed_by_name: 'Bình',
        batch_file_name: null,
      },
    ]);
    const service = new NetoffPartnerService(
      { query } as unknown as DataSource,
      {} as NetoffFlowCommandService,
      {} as NetoffFlowQueryService,
    );
    const out = await service.history('v1');
    expect(query).toHaveBeenCalledWith(SOURCE_HISTORY_SQL, ['v1']);
    expect(out.items[0]).toMatchObject({
      code: 'i1',
      amount: 10,
      reversedBy: 'Bình',
      reverseReason: 'nhầm',
    });
  });
});

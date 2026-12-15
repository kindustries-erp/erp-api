import type { DataSource } from 'typeorm';

import {
  TARGET_ALLOCATIONS_SQL,
  TARGET_CANDIDATES_SQL,
  TARGET_SOURCE_IDS_SQL,
} from '../helpers/netoff-target.sql';
import type { NetoffFlowCommandService } from './netoff-flow-command.service';
import { NetoffTargetQueryService } from './netoff-target-query.service';

describe('NetoffTargetQueryService', () => {
  it('kéo cấn trừ V1 của các dòng liên quan vào sổ rồi mới đọc', async () => {
    const order: string[] = [];
    const query = jest.fn(async (sql: string) => {
      order.push(sql);
      return sql === TARGET_SOURCE_IDS_SQL ? [{ id: 'v1' }, { id: 'v2' }] : [];
    });
    const flow = {
      refresh: jest.fn(async () => {
        order.push('refresh');
        return 0;
      }),
    };
    const service = new NetoffTargetQueryService(
      { query } as unknown as DataSource,
      flow as unknown as NetoffFlowCommandService,
    );

    await service.allocations('i1');

    expect(flow.refresh).toHaveBeenCalledWith(['v1', 'v2']);
    expect(order).toEqual([
      TARGET_SOURCE_IDS_SQL,
      'refresh',
      TARGET_ALLOCATIONS_SQL,
    ]);
  });

  const setup = (rows: object[]) => {
    const query = jest.fn(async () => rows);
    const service = new NetoffTargetQueryService(
      { query } as unknown as DataSource,
      {} as NetoffFlowCommandService,
    );
    return { service, query };
  };
  const row = {
    id: 'i1',
    code: 'C26T-1',
    invoice_no: '123',
    issue_date: '2026-11-01',
    cash_direction: 'OUT',
    total_amount: 1000,
    offset_amount: 100,
    used_amount: 250.5,
    tax_invoice_status: 1,
    is_deleted: false,
    partner_id: 'p1',
  };

  it('số còn phải cấn = tổng trừ HĐ điều chỉnh trừ đã cấn', async () => {
    const invoice = await setup([row]).service.invoice('i1');
    expect(invoice).toMatchObject({
      total: 900,
      used: 250.5,
      remaining: 649.5,
      blockedReason: null,
    });
  });

  it('không tìm thấy hóa đơn thì 404', async () => {
    await expect(setup([]).service.invoice('x')).rejects.toThrow(
      'Không tìm thấy hóa đơn',
    );
  });

  it('gợi ý: bỏ qua khi đã cấn đủ, bị chặn hoặc không có nguồn được sửa', async () => {
    const { service, query } = setup([row]);
    const invoice = await service.invoice('i1');
    query.mockClear();
    const filter = { sources: ['BANK'], branchId: null };

    await service.candidates({ ...invoice, remaining: 0 }, filter);
    await service.candidates({ ...invoice, blockedReason: 'x' }, filter);
    await service.candidates(invoice, { ...filter, sources: [] });
    expect(query).not.toHaveBeenCalled();

    await service.candidates(invoice, { ...filter, search: '1.500' });
    expect(query).toHaveBeenCalledWith(TARGET_CANDIDATES_SQL, [
      'OUT',
      ['BANK'],
      null,
      'i1',
      '2026-11-01',
      'p1',
      649.5,
      '123',
      '%1.500%',
      '%1500%',
    ]);
  });
});

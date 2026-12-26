import type { DataSource } from 'typeorm';

import {
  PARTNER_FLOW_ACCOUNTS_SQL,
  PARTNER_FLOW_DETAIL_SQL,
  PARTNER_FLOW_MONTHS_SQL,
  PARTNER_FLOW_SUMMARY_SQL,
  partnerFlowPageSql,
} from '../helpers/cashflow-partner-flow.sql';
import { CashflowPartnerFlowService } from './cashflow-partner-flow.service';

const PERIOD = { date_from: '2026-12-01', date_to: '2026-12-26' };
const SCOPE = { branchId: null, sourceType: 'BANK' as const };
const ROW = {
  partnerKey: 'name_a',
  partnerId: null,
  name: 'A',
  cashIn: 100,
  cashOut: 30,
  net: 70,
  count: 2,
  lastDate: '2026-12-20',
};

function setup(rows: unknown[] = [{ ...ROW, totalRows: 41 }]) {
  const query = jest.fn((sql: string, _params: unknown[]) => {
    if (sql === PARTNER_FLOW_SUMMARY_SQL)
      return Promise.resolve([
        { partners: 41, cashIn: 900, cashOut: 400, unlinked: 800 },
      ]);
    if (sql === PARTNER_FLOW_MONTHS_SQL)
      return Promise.resolve([
        { partnerKey: 'name_a', month: '2026-12', cashIn: 100, cashOut: 30 },
      ]);
    if (sql === PARTNER_FLOW_ACCOUNTS_SQL)
      return Promise.resolve([{ account: '01', bank: 'NH', count: 2 }]);
    return Promise.resolve(rows);
  });
  return {
    query,
    service: new CashflowPartnerFlowService({ query } as unknown as DataSource),
  };
}

describe('CashflowPartnerFlowService', () => {
  it('trả dòng kèm 12 tháng, phân trang và tổng của cả tab', async () => {
    const out = await setup().service.list({ ...PERIOD, page: 2 }, SCOPE);
    expect(out.items[0]).toMatchObject({ name: 'A', net: 70 });
    expect(out.items[0].months).toHaveLength(12);
    expect(out.items[0].months[11]).toEqual({
      month: '2026-12',
      cashIn: 100,
      cashOut: 30,
    });
    expect(out.pagination).toMatchObject({ page: 2, total: 41 });
    expect(out.summary.cashIn).toBe(900);
    expect(out.compare).toBeNull();
  });

  it('từ khóa được thoát ký tự đại diện, bộ lọc và trang đi vào tham số', async () => {
    const { service, query } = setup();
    await service.list(
      { ...PERIOD, search: ' 50%_a ', flow: 'UNLINKED', page: 3, pageSize: 10 },
      SCOPE,
    );
    expect(query).toHaveBeenCalledWith(partnerFlowPageSql(), [
      '2026-12-01',
      '2026-12-26',
      null,
      'BANK',
      '50\\%\\_a',
      'UNLINKED',
      10,
      20,
    ]);
  });

  it('không có dòng thì không hỏi số liệu tháng', async () => {
    const { service, query } = setup([]);
    const out = await service.list(PERIOD, SCOPE);
    expect(out.items).toEqual([]);
    expect(out.pagination.total).toBe(0);
    expect(query.mock.calls.some(([s]) => s === PARTNER_FLOW_MONTHS_SQL)).toBe(
      false,
    );
  });

  it('chi tiết gồm số tài khoản; khóa lạ trả 404', async () => {
    const { service, query } = setup([ROW]);
    const out = await service.detail(
      { ...PERIOD, partnerKey: 'name_a' },
      SCOPE,
    );
    expect(out.accounts).toEqual([{ account: '01', bank: 'NH', count: 2 }]);
    expect(query).toHaveBeenCalledWith(PARTNER_FLOW_DETAIL_SQL, [
      '2026-12-01',
      '2026-12-26',
      null,
      'BANK',
      'name_a',
    ]);
    await expect(
      setup([]).service.detail({ ...PERIOD, partnerKey: 'x' }, SCOPE),
    ).rejects.toThrow('không có giao dịch');
  });

  it('cột sắp xếp chỉ lấy từ danh sách cho phép', () => {
    expect(partnerFlowPageSql('net', 'ASC')).toContain(
      'ORDER BY p.net ASC NULLS LAST',
    );
    expect(partnerFlowPageSql()).toContain(`(p."partnerKey" = 'blank')`);
  });
});

import type { DataSource } from 'typeorm';

import type { RbacAccessService } from '@/v2/core/platform/rbac';
import type { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';

import { RECONCILIATION_GARAGE_MAX_SOURCE_ROWS } from '../helpers/reconciliation-garage-columns';
import {
  WORK_DEBTS_SQL,
  WORK_FIND_INVOICES_SQL,
  WORK_INVOICE_LINKS_SQL,
  WORK_INVOICE_SHARES_SQL,
  WORK_INVOICES_SQL,
  WORK_OUTSIDE_INVOICES_SQL,
  WORK_OUTSIDE_STATEMENTS_SQL,
  WORK_STATEMENTS_SQL,
  WORK_VOUCHERS_SQL,
} from '../helpers/reconciliation-garage-sources.sql';
import type { ReconciliationGarageCaseInfo } from '../helpers/reconciliation-garage.types';
import { sourcePeriod } from './reconciliation-garage-collect.service';
import { ReconciliationGarageSourcesService } from './reconciliation-garage-sources.service';

const ALL = { invoices: true, bank: true, cash: true };
const PERIOD = { from: '2026-12-01', to: '2026-12-31' };
const CASES = [
  { id: 'c1', customer: 'Khách A' },
] as unknown as ReconciliationGarageCaseInfo[];

function setup(rows: Map<string, unknown[]>, sources: string[] = []) {
  const query = jest.fn((sql: string, _params: unknown[]) =>
    Promise.resolve(rows.get(sql) ?? []),
  );
  const service = new ReconciliationGarageSourcesService(
    { query } as unknown as DataSource,
    {
      getUserPermissions: jest.fn().mockResolvedValue([]),
    } as unknown as RbacAccessService,
    {
      allowedSources: jest.fn().mockResolvedValue(sources),
    } as unknown as CashflowSourceAccessService,
  );
  const asked = () => query.mock.calls.map(([sql]) => sql);
  return { service, query, asked };
}

const debt = (id: string, patch: object) => ({
  id,
  caseId: 'c1',
  partyType: 'SUPPLIER',
  partyKey: id,
  partyCode: '',
  partyName: 'NCC X',
  amount: 100,
  outstanding: 100,
  ...patch,
});
const invoice = (id: string, sellerTaxCode: string) => ({
  id,
  direction: 'IN',
  date: '2026-12-02',
  serialNo: 'K26',
  invoiceNo: '7',
  party: 'NCC',
  taxCode: sellerTaxCode,
  sellerTaxCode,
  vatRate: 0.08,
  vat: 8,
  total: 108,
  taxStatus: null,
  adjustment: 0,
  isLinkedAdjustment: false,
});

describe('ReconciliationGarageSourcesService', () => {
  it('quyền: chưa đăng nhập thì không xem gì; thiếu quyền hóa đơn, chỉ có sổ quỹ', async () => {
    const { service } = setup(new Map(), ['CASH']);
    expect(await service.access(null)).toEqual({
      invoices: false,
      bank: false,
      cash: false,
    });
    expect(await service.access('u1')).toEqual({
      invoices: false,
      bank: false,
      cash: true,
    });
  });

  it('thiếu quyền thì không đọc hóa đơn, sao kê và không lộ mã sao kê của phiếu', async () => {
    const { service, asked } = setup(
      new Map([[WORK_VOUCHERS_SQL, [{ id: 'v1', statementCode: 'BNK-1' }]]]),
    );
    const out = await service.load(CASES, new Map(), PERIOD, {
      invoices: false,
      bank: false,
      cash: false,
    });
    for (const sql of [
      WORK_INVOICES_SQL,
      WORK_INVOICE_SHARES_SQL,
      WORK_INVOICE_LINKS_SQL,
      WORK_STATEMENTS_SQL,
    ]) {
      expect(asked()).not.toContain(sql);
    }
    expect(out.vouchers[0].statementCode).toBeNull();
  });

  it('đối tượng trùng tên trong cùng hạng mục được đánh số; không tên thì lấy khách của phiếu', async () => {
    const { service } = setup(
      new Map([
        [
          WORK_DEBTS_SQL,
          [
            debt('d1', {}),
            debt('d2', { partyName: 'ncc x' }),
            debt('d3', { partyType: 'CUSTOMER', partyName: '' }),
          ],
        ],
      ]),
    );
    const { debts } = await service.load(CASES, new Map(), PERIOD, ALL);
    expect(debts.map((d) => [d.category, d.party])).toEqual([
      ['SUPPLIER', 'NCC X'],
      ['SUPPLIER', 'ncc x (2)'],
      ['CUSTOMER', 'Khách A'],
    ]);
  });

  it('hai hóa đơn trùng ký hiệu và số thì mã có thêm MST người bán', async () => {
    const { service, query } = setup(new Map());
    query.mockImplementation((sql: string, params: unknown[]) =>
      Promise.resolve(
        sql === WORK_INVOICES_SQL && params[3] === 'IN'
          ? [invoice('i1', '0301'), invoice('i2', '0302')]
          : [],
      ),
    );
    const { invoices } = await service.load(CASES, new Map(), PERIOD, ALL);
    expect(invoices.map((i) => i.code)).toEqual(['K26-7-0301', 'K26-7-0302']);
    expect(invoices[0]).toMatchObject({ preTax: 100, state: 'Hợp lệ' });
  });

  it('chứng từ cả năm: hóa đơn, sao kê theo khoảng rộng, thu chi vẫn theo kỳ, kèm phần đã dùng ngoài kỳ', async () => {
    const wide = sourcePeriod(PERIOD);
    expect(wide).toEqual({ from: '2025-10-01', to: '2026-12-31' });
    expect(sourcePeriod({ from: '2026-12-15', to: '2027-01-10' })).toEqual({
      from: '2025-10-01',
      to: '2027-12-31',
    });
    const { service, query } = setup(new Map());
    query.mockImplementation((sql: string, params: unknown[]) =>
      Promise.resolve(
        sql === WORK_INVOICES_SQL && params[3] === 'IN'
          ? [invoice('i1', '0301')]
          : sql === WORK_STATEMENTS_SQL
            ? [{ id: 's1', code: 'NH-1' }]
            : sql === WORK_OUTSIDE_INVOICES_SQL
              ? [{ id: 'i1', amount: 40, cases: ['PDV-9'] }]
              : sql === WORK_OUTSIDE_STATEMENTS_SQL
                ? [{ id: 's1', amount: 70, cases: null }]
                : [],
      ),
    );
    const out = await service.load(CASES, new Map(), PERIOD, ALL, wide);
    const paramsOf = (sql: string) =>
      query.mock.calls.find(([q]) => q === sql)![1];
    expect(paramsOf(WORK_INVOICES_SQL)).toEqual(
      expect.arrayContaining([wide.from, wide.to]),
    );
    expect(paramsOf(WORK_STATEMENTS_SQL)).toEqual(
      expect.arrayContaining([wide.from, wide.to]),
    );
    expect(paramsOf(WORK_VOUCHERS_SQL)).toEqual(
      expect.arrayContaining([PERIOD.from, PERIOD.to]),
    );
    expect(paramsOf(WORK_OUTSIDE_INVOICES_SQL)).toEqual([['i1'], ['c1']]);
    expect(out.outside!.invoice.get('K26-7')).toEqual({
      amount: 40,
      cases: ['PDV-9'],
    });
    expect(out.outside!.statement.get('NH-1')).toEqual({
      amount: 70,
      cases: [],
    });
  });

  it('quá giới hạn dòng thì báo thu hẹp kỳ', async () => {
    const { service } = setup(
      new Map([
        [
          WORK_VOUCHERS_SQL,
          Array.from(
            { length: RECONCILIATION_GARAGE_MAX_SOURCE_ROWS + 1 },
            () => ({}),
          ),
        ],
      ]),
    );
    await expect(service.load(CASES, new Map(), PERIOD, ALL)).rejects.toThrow(
      'thu hẹp khoảng ngày',
    );
  });

  it('tra hóa đơn: mỗi mã giữ danh sách riêng, mã không có thì rỗng', async () => {
    const { service } = setup(
      new Map([
        [
          WORK_FIND_INVOICES_SQL,
          [{ idx: 2, id: 'i1', sellerTaxCode: '0301', room: 50 }],
        ],
      ]),
    );
    const found = await service.findInvoices(['OUT|A-1', 'IN|K26-7']);
    expect(found.get('OUT|A-1')).toEqual([]);
    expect(found.get('IN|K26-7')).toEqual([
      { id: 'i1', sellerTaxCode: '0301', room: 50 },
    ]);
  });
});

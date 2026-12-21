import { NotFoundException } from '@nestjs/common';

import {
  type FlowCommandMeta,
  FlowRejectedException,
} from '@/v2/core/flows/base';

import {
  CANCEL_MATCH_SQL,
  FIND_MATCH_SQL,
  INSERT_MATCHES_SQL,
  LOCK_MATCH_INVOICES_SQL,
  MATCH_INVOICES_SQL,
  RELEASE_INACTIVE_MATCHES_SQL,
} from '../helpers/invoice-adjustment-match.sql';
import { InvoiceAdjustmentMatchFlowService } from './invoice-adjustment-match-flow.service';

const invoice = (over: object) => ({
  id: 'o',
  direction: 'OUT',
  invoice_no: '1827',
  serial_no: 'C26TGA',
  invoice_date: '2026-09-30',
  seller_tax_code: '0318',
  tax_invoice_status: 5,
  total_amount: 1000,
  adjustment_count: 0,
  effective_amount: 1000,
  paid_amount: 0,
  linked: false,
  ...over,
});
const match = { id: 'm1', original_invoice_id: 'o', adjusting_invoice_id: 'a' };
const meta: FlowCommandMeta = {
  actorId: 'u1',
  idempotencyKey: 'k1',
  dryRun: false,
  note: 'ghi chú',
};
const pairs = [
  {
    adjustingInvoiceId: 'a',
    originalInvoiceId: 'o',
    basis: 'REFERENCE' as const,
  },
];

function setup(
  opts: { original?: object; found?: object[]; cancelled?: object[] } = {},
) {
  const rows = [
    invoice(opts.original ?? {}),
    invoice({
      id: 'a',
      invoice_no: '1840',
      invoice_date: '2026-10-05',
      tax_invoice_status: 3,
      total_amount: -400,
      effective_amount: -400,
    }),
  ];
  const calls: string[] = [];
  const query = jest.fn(async (sql: string, params: unknown[]) => {
    calls.push(sql);
    if (sql === MATCH_INVOICES_SQL)
      return rows.filter((r) => (params[0] as string[]).includes(r.id));
    if (sql === INSERT_MATCHES_SQL) return [match];
    if (sql === FIND_MATCH_SQL) return opts.found ?? [match];
    if (sql === CANCEL_MATCH_SQL) {
      const updated = opts.cancelled ?? [{ id: 'm1' }];
      return [updated, updated.length];
    }
    return [];
  });
  const saved = new Map<string, unknown>();
  const idempotency = {
    claim: async (_m: unknown, c: { operation: string; key: string }) =>
      saved.get(c.operation + c.key) ?? null,
    save: async (
      _m: unknown,
      c: { operation: string; key: string },
      result: unknown,
    ) => void saved.set(c.operation + c.key, result),
  };
  const dataSource = {
    transaction: (work: (m: unknown) => unknown) => work({ query }),
  };
  const flow = new InvoiceAdjustmentMatchFlowService(
    dataSource as any,
    idempotency as any,
  );
  return { flow, query, calls };
}

describe('InvoiceAdjustmentMatchFlowService', () => {
  it('khóa theo thứ tự id rồi mới đọc số, ghi căn cứ và người ghép', async () => {
    const { flow, query, calls } = setup();
    const out = await flow.match(pairs, meta);
    expect(calls.slice(0, 4)).toEqual([
      LOCK_MATCH_INVOICES_SQL,
      MATCH_INVOICES_SQL,
      RELEASE_INACTIVE_MATCHES_SQL,
      INSERT_MATCHES_SQL,
    ]);
    expect(query.mock.calls[0][1]).toEqual([['a', 'o']]);
    expect(query.mock.calls[2][1]).toEqual([['a'], 'u1']);
    expect(query.mock.calls[3][1]).toEqual([
      ['o'],
      ['a'],
      ['REFERENCE'],
      'u1',
      'ghi chú',
    ]);
    expect(out.data.matches).toEqual([
      { matchId: 'm1', originalInvoiceId: 'o', adjustingInvoiceId: 'a' },
    ]);
    expect(out.balances[0].ref.id).toBe('o');
  });

  it('gửi lại cùng khóa không ghi lần hai', async () => {
    const { flow, calls } = setup();
    await flow.match(pairs, meta);
    await expect(flow.match(pairs, meta)).resolves.toMatchObject({
      replayed: true,
    });
    expect(calls.filter((sql) => sql === INSERT_MATCHES_SQL)).toHaveLength(1);
  });

  it('có lỗi thì không ghi cặp nào; chạy thử trả lỗi trong issues', async () => {
    const { flow, calls } = setup({ original: { effective_amount: 100 } });
    await expect(flow.match(pairs, meta)).rejects.toBeInstanceOf(
      FlowRejectedException,
    );
    const dry = await flow.match(pairs, { ...meta, dryRun: true });
    expect(dry.issues[0].code).toBe('OVER_ORIGINAL');
    expect(calls).not.toContain(INSERT_MATCHES_SQL);
  });

  it('hóa đơn không còn: 404', async () => {
    const { flow } = setup();
    await expect(
      flow.match([{ ...pairs[0], originalInvoiceId: 'x' }], meta),
    ).rejects.toThrow('Không tìm thấy hóa đơn: x');
  });

  it('bỏ ghép giữ dòng cũ với người và lý do', async () => {
    const { flow, query } = setup();
    const out = await flow.cancel('m1', 'ghép nhầm', meta);
    expect(query).toHaveBeenCalledWith(CANCEL_MATCH_SQL, [
      'm1',
      'u1',
      'ghép nhầm',
    ]);
    expect(out.data.cancelled.matchId).toBe('m1');
  });

  it('bỏ ghép phần tăng mà phần giảm còn lại vượt hóa đơn gốc thì chặn', async () => {
    const { flow } = setup({ original: { effective_amount: -40 } });
    await expect(flow.cancel('m1', 'x', meta)).rejects.toThrow(
      'hãy bỏ ghép hóa đơn điều chỉnh giảm trước',
    );
  });

  it.each([
    ['không có', { found: [] }],
    ['người khác vừa bỏ', { cancelled: [] }],
  ])('bỏ ghép khi lần ghép %s: 404', async (_name, opts) => {
    await expect(
      setup(opts).flow.cancel('m1', 'x', meta),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

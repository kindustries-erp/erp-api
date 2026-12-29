import { noNetting } from '@/v2/modules/cashflow-garage/testing/voucher-flow.testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';

import type { FlowCommandMeta } from '@/v2/core/flows/base';
import type {
  NetoffAllocationRecord,
  NetoffNewAllocation,
} from '@/v2/core/flows/netoff';

import {
  GarageDebtTargetAdapter,
  type LockedDebtRow,
} from '../adapters/garage-debt-target.adapter';
import { InvoiceSourceAdapter } from '../adapters/invoice-source.adapter';
import { DebtInvoicesCommandService } from './debt-invoices-command.service';

const CALLER = { branchId: undefined, strictBranchId: undefined };
const debt = (
  id: string,
  originalAmount: number,
  over: Partial<LockedDebtRow> & { caseId?: string } = {},
) => ({
  id,
  caseId: 'c1',
  direction: 'RECEIVABLE' as const,
  partyType: 'CUSTOMER',
  partyKey: '',
  partyLabel: id,
  originalAmount,
  active: true,
  ...over,
});
const invoice = (id: string, total: number, cash: 'IN' | 'OUT' = 'IN') => ({
  id,
  code: id,
  cash_direction: cash,
  total_amount: total,
  tax_invoice_status: 1,
  is_deleted: false,
  adjustment_amount: 0,
  linked_cash: 0,
  original_code: null,
  original_found: false,
});

/** Sổ, khóa chống ghi trùng và liên kết phiếu nằm trong bộ nhớ; transaction giả trả lại khi lỗi. */
function setup(opts: { failLink?: boolean; outsideBranch?: boolean } = {}) {
  const debts = [
    debt('kh', 4_000_000),
    debt('bh', 6_000_000, { partyType: 'INSURER' }),
    debt('kh2', 4_000_000, { caseId: 'c2' }),
    debt('tho', 2_000_000, {
      direction: 'PAYABLE',
      partyType: 'SUPPLIER',
      partyKey: 'THO',
    }),
    debt('oj', 1_000_000, { active: false }),
  ];
  const frozen = JSON.stringify(debts);
  const invoices = [
    invoice('hd10', 10_000_000),
    invoice('hd1', 1_000_000),
    invoice('vao', 2_000_000, 'OUT'),
  ];
  let db = {
    rows: [] as NetoffAllocationRecord[],
    keys: {} as Record<string, unknown>,
    links: [] as string[],
  };
  const log: string[] = [];
  const active = () => db.rows.filter((r) => !r.reversedAt && !r.reversalOfId);
  const total = (keyOf: (r: NetoffAllocationRecord) => string) => {
    const out = new Map<string, number>();
    active().forEach((r) =>
      out.set(keyOf(r), (out.get(keyOf(r)) ?? 0) + r.amount),
    );
    return out;
  };
  const ledger = {
    findByIds: (_m: unknown, ids: string[]) =>
      Promise.resolve(db.rows.filter((r) => ids.includes(r.id))),
    findByKeys: (_m: unknown, keys: string[]) =>
      Promise.resolve(db.rows.filter((r) => keys.includes(r.idempotencyKey))),
    usedBySource: () =>
      Promise.resolve(total((r) => `${r.sourceId}|${r.pool}`)),
    usedByTarget: () => Promise.resolve(total((r) => r.targetId)),
    apply: (_m: unknown, rows: NetoffNewAllocation[]) => {
      const saved = rows.map((r) => ({
        ...r,
        id: `a${db.rows.length + 1}-${r.targetId}`,
        origin: 'NATIVE',
        reversedAt: null,
        reversalOfId: null,
      }));
      db.rows.push(...saved);
      return Promise.resolve(saved);
    },
    reverse: (_m: unknown, ids: string[]) => {
      db.rows
        .filter((r) => ids.includes(r.id))
        .forEach((r) => (r.reversedAt = new Date()));
      return Promise.resolve();
    },
  };
  const manager = {
    query: jest.fn((sql: string, [ids]: [string[]]) => {
      if (sql.includes('NOT ($2::uuid = ANY(i.branch_ids))')) {
        return Promise.resolve(opts.outsideBranch ? [{}] : []);
      }
      if (sql.includes('FROM finance_invoices')) {
        if (/^\s*SELECT i\.id FROM/.test(sql)) log.push('khóa hóa đơn');
        return Promise.resolve(invoices.filter((i) => ids.includes(i.id)));
      }
      if (sql.includes('FOR UPDATE')) log.push('khóa nợ');
      return Promise.resolve(
        debts
          .filter((d) => ids.includes(d.id))
          .map((d) => ({ ...d, debtId: d.id })),
      );
    }),
  };
  const dataSource = {
    transaction: async (work: (m: unknown) => Promise<unknown>) => {
      const before = structuredClone(db);
      try {
        return await work(manager);
      } catch (error) {
        db = before;
        throw error;
      }
    },
  };
  const idempotency = {
    claim: (_m: unknown, c: { key: string }) =>
      Promise.resolve(db.keys[c.key] ?? null),
    save: (_m: unknown, c: { key: string }, result: unknown) => {
      db.keys[c.key] = result;
      return Promise.resolve();
    },
  };
  const cases = {
    findOwned: jest.fn((_m: unknown, _b: unknown, id: string) => {
      log.push(`khóa phiếu ${id}`);
      return Promise.resolve({ id });
    }),
  };
  const links = {
    linkInTransaction: jest.fn(
      (
        _m: unknown,
        _b: unknown,
        caseId: string,
        items: { invoiceId: string; linkType: string }[],
      ) => {
        if (opts.failLink) return Promise.reject(new Error('lỗi gắn'));
        const fresh = items
          .map((i) => `${caseId}:${i.invoiceId}:${i.linkType}`)
          .filter((key) => !db.links.includes(key));
        db.links.push(...new Set(fresh));
        return Promise.resolve({ created: fresh, excludeFromDebt: null });
      },
    ),
    afterCommit: jest.fn(() => Promise.resolve()),
  };
  const service = new DebtInvoicesCommandService(
    dataSource as never,
    idempotency as never,
    noNetting(),
    new InvoiceSourceAdapter(),
    new GarageDebtTargetAdapter(),
    ledger as never,
    cases as never,
    links as never,
  );
  let n = 0;
  const meta = (over: Partial<FlowCommandMeta> = {}): FlowCommandMeta => ({
    actorId: 'u1',
    idempotencyKey: `k${(n += 1)}`,
    dryRun: false,
    note: null,
    ...over,
  });
  const allocate = (
    lines: [string, string, number][],
    over: Partial<FlowCommandMeta> = {},
    caller:
      | typeof CALLER
      | { branchId: string; strictBranchId: string } = CALLER,
  ) =>
    service.allocate(
      caller as never,
      lines.map(([invoiceId, debtId, amount]) => ({
        invoiceId,
        debtId,
        amount,
      })),
      meta(over),
    );
  return {
    service,
    allocate,
    meta,
    log,
    links,
    active,
    db: () => db,
    debtsUntouched: () => JSON.stringify(debts) === frozen,
  };
}

describe('DebtInvoicesCommandService (sổ giả, lõi cấn trừ và adapter thật)', () => {
  it('hóa đơn 10 triệu chia 4 và 6 triệu, cấn thêm 1 đồng bị chặn, công nợ không đổi', async () => {
    const t = setup();
    const result = await t.allocate([
      ['hd10', 'kh', 4_000_000],
      ['hd10', 'bh', 6_000_000],
    ]);
    expect(result.data.created).toHaveLength(2);
    expect(t.active()).toMatchObject([
      { sourceType: 'INVOICE', targetType: 'GARAGE_DEBT', pool: 'GARAGE_DEBT' },
      { sourceType: 'INVOICE', targetType: 'GARAGE_DEBT', pool: 'GARAGE_DEBT' },
    ]);
    await expect(t.allocate([['hd10', 'kh2', 1]])).rejects.toThrow(
      BadRequestException,
    );
    await expect(t.allocate([['hd1', 'kh', 1]])).rejects.toThrow(
      BadRequestException,
    );
    expect(t.active()).toHaveLength(2);
    expect(t.debtsUntouched()).toBe(true);
  });

  it('gắn hóa đơn vào đúng phiếu, đúng chiều; hóa đơn đã gắn không gắn lại', async () => {
    const t = setup();
    await t.allocate([
      ['hd10', 'kh', 1_000_000],
      ['hd10', 'kh2', 2_000_000],
      ['vao', 'tho', 2_000_000],
    ]);
    expect(t.db().links.sort()).toEqual([
      'c1:hd10:OUT',
      'c1:vao:IN',
      'c2:hd10:OUT',
    ]);
    expect(t.links.afterCommit).toHaveBeenCalledTimes(2);
    await t.allocate([['hd10', 'bh', 1_000_000]]);
    expect(t.links.afterCommit).toHaveBeenCalledTimes(2);
  });

  it('khóa phiếu trước, rồi hóa đơn, rồi khoản nợ', async () => {
    const t = setup();
    await t.allocate([
      ['hd10', 'kh2', 1],
      ['hd10', 'kh', 1],
    ]);
    expect(t.log).toEqual([
      'khóa phiếu c1',
      'khóa phiếu c2',
      'khóa hóa đơn',
      'khóa nợ',
    ]);
  });

  it('sai chiều và khoản hết hiệu lực bị chặn', async () => {
    const t = setup();
    await expect(t.allocate([['hd1', 'tho', 1]])).rejects.toThrow(
      'không cùng chiều',
    );
    await expect(t.allocate([['vao', 'kh', 1]])).rejects.toThrow(
      'không cùng chiều',
    );
    await expect(t.allocate([['hd1', 'oj', 1]])).rejects.toThrow(
      'gắn hóa đơn đầu ra',
    );
    expect(t.db().rows).toEqual([]);
  });

  it('gửi lặp cùng khóa chỉ ghi một lần', async () => {
    const t = setup();
    const line: [string, string, number][] = [['hd1', 'kh', 500]];
    await t.allocate(line, { idempotencyKey: 'x' });
    const again = await t.allocate(line, { idempotencyKey: 'x' });
    expect(again.replayed).toBe(true);
    expect(t.active()).toHaveLength(1);
    expect(t.links.afterCommit).toHaveBeenCalledTimes(1);
  });

  it('gắn hóa đơn lỗi thì hoàn lại cả lần cấn', async () => {
    const t = setup({ failLink: true });
    await expect(t.allocate([['hd1', 'kh', 500]])).rejects.toThrow('lỗi gắn');
    expect(t.db().rows).toEqual([]);
    expect(t.links.afterCommit).not.toHaveBeenCalled();
  });

  it('chạy thử trả lỗi và số dư, không ghi, không gắn', async () => {
    const t = setup();
    const result = await t.allocate([['hd1', 'kh', 1_000_001]], {
      dryRun: true,
    });
    expect(result.issues.map((i) => i.code)).toEqual(['OVER_SOURCE']);
    expect(t.db().rows).toEqual([]);
    expect(t.links.linkInTransaction).not.toHaveBeenCalled();
  });

  it('gỡ cấn trả lại sức chứa, giữ hóa đơn trong phiếu; gỡ lần hai báo đã đổi', async () => {
    const t = setup();
    const { data } = await t.allocate([['hd1', 'kh', 1_000_000]]);
    const ids = [data.created[0].id];
    await t.service.release(CALLER, ids, t.meta());
    expect(t.active()).toEqual([]);
    expect(t.db().links).toEqual(['c1:hd1:OUT']);
    await expect(t.service.release(CALLER, ids, t.meta())).rejects.toThrow(
      'đã thay đổi',
    );
    await t.allocate([['hd1', 'kh', 1_000_000]]);
    expect(t.active()).toHaveLength(1);
  });

  it('không gỡ được dòng cấn sao kê qua đường này', async () => {
    const t = setup();
    await t.allocate([['hd1', 'kh', 5]]);
    t.db().rows[0].sourceType = 'CASHFLOW';
    await expect(
      t.service.release(CALLER, [t.db().rows[0].id], t.meta()),
    ).rejects.toThrow(NotFoundException);
  });

  it('không thấy hóa đơn hay khoản nợ thì báo đúng thứ thiếu', async () => {
    const t = setup();
    await expect(t.allocate([['khong', 'kh', 1]])).rejects.toThrow(
      'Không tìm thấy hóa đơn',
    );
    await expect(t.allocate([['hd1', 'khong', 1]])).rejects.toThrow(
      'Không tìm thấy khoản nợ',
    );
  });

  it('quyền giới hạn chi nhánh: hóa đơn chi nhánh khác bị từ chối', async () => {
    const t = setup({ outsideBranch: true });
    const caller = { branchId: 'b1', strictBranchId: 'b1' };
    await expect(t.allocate([['hd1', 'kh', 1]], {}, caller)).rejects.toThrow(
      'không thuộc chi nhánh',
    );
    expect(t.db().rows).toEqual([]);
  });
});

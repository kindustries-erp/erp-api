import { ConflictException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import {
  type FlowCommandMeta,
  FlowRejectedException,
} from '@/v2/core/flows/base';
import type { FlowIdempotencyPort } from '@/v2/core/platform/flow-idempotency';

import type {
  NetoffAllocationRecord,
  NetoffFlowEventPort,
  NetoffLedgerPort,
  NetoffNewAllocation,
  NetoffSource,
  NetoffSourcePort,
  NetoffTarget,
  NetoffTargetPort,
} from '../contracts/netoff-flow-core.contract';
import {
  AbstractNetoffFlowService,
  MAX_NETOFF_BATCH_LINES,
  type NetoffContext,
} from './abstract-netoff-flow.service';

/** Sổ trong bộ nhớ có rollback, để kiểm hợp đồng của lõi mà không cần DB. */
class MemoryLedger implements NetoffLedgerPort {
  rows: NetoffAllocationRecord[] = [];
  private seq = 0;

  private active() {
    return this.rows.filter((r) => !r.reversedAt && !r.reversalOfId);
  }
  private sum(
    rows: NetoffAllocationRecord[],
    key: (r: NetoffAllocationRecord) => string,
  ) {
    const map = new Map<string, number>();
    rows.forEach((r) => map.set(key(r), (map.get(key(r)) ?? 0) + r.amount));
    return map;
  }
  async findByIds(_m: EntityManager, ids: string[]) {
    return this.rows.filter((r) => ids.includes(r.id)).map((r) => ({ ...r }));
  }
  async findByKeys(_m: EntityManager, keys: string[]) {
    return this.rows.filter((r) => keys.includes(r.idempotencyKey));
  }
  async usedBySource(_m: EntityManager, _t: string, ids: string[]) {
    return this.sum(
      this.active().filter((r) => ids.includes(r.sourceId)),
      (r) => `${r.sourceId}|${r.pool}`,
    );
  }
  async usedByTarget(_m: EntityManager, type: string, ids: string[]) {
    return this.sum(
      this.active().filter(
        (r) => r.targetType === type && ids.includes(r.targetId),
      ),
      (r) => r.targetId,
    );
  }
  async apply(_m: EntityManager, inputs: NetoffNewAllocation[]) {
    const created = inputs.map((i) => ({
      ...i,
      id: `al${++this.seq}`,
      origin: 'NATIVE',
      reversedAt: null,
      reversalOfId: null,
    }));
    this.rows.push(...created);
    return created;
  }
  async reverse(_m: EntityManager, ids: string[]) {
    this.rows = this.rows.map((r) =>
      ids.includes(r.id) ? { ...r, reversedAt: new Date() } : r,
    );
  }
}

const rows = <T extends { id: string }>(all: T[], ids: string[]) =>
  all.filter((r) => ids.includes(r.id));

class TestFlow extends AbstractNetoffFlowService {
  protected readonly source: NetoffSourcePort;
  protected readonly targets: NetoffTargetPort[];

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: NetoffFlowEventPort,
    protected readonly idempotency: FlowIdempotencyPort,
    protected readonly ledger: MemoryLedger,
  ) {
    super();
    const sources: NetoffSource[] = [
      { id: 's1', code: 'SK1', direction: 'IN', amount: 100 },
    ];
    const invoices: NetoffTarget[] = [
      { id: 'i1', code: 'HD1', direction: 'IN', payable: 70 },
      { id: 'i2', code: 'HD2', direction: 'IN', payable: 70 },
    ];
    const garage: NetoffTarget[] = [
      { id: 'g1', code: 'PT1', direction: 'IN', payable: 100 },
    ];
    this.source = {
      sourceType: 'CASHFLOW',
      lock: async (_m, ids) => rows(sources, ids),
    };
    this.targets = [
      {
        targetType: 'INVOICE',
        pool: 'INVOICE',
        allOrNothing: false,
        lock: async (_m, ids) => rows(invoices, ids),
      },
      {
        targetType: 'GARAGE',
        pool: 'GARAGE',
        allOrNothing: true,
        lock: async (_m, ids) => rows(garage, ids),
      },
    ];
  }
}

function setup() {
  const ledger = new MemoryLedger();
  const publish = jest.fn().mockResolvedValue(undefined);
  const saved = new Map<string, unknown>();
  const idempotency: FlowIdempotencyPort = {
    claim: async (_m, c) => saved.get(`${c.operation}|${c.key}`) ?? null,
    save: async (_m, c, result) => {
      saved.set(`${c.operation}|${c.key}`, result);
    },
  };
  const dataSource = {
    transaction: async (cb: (m: EntityManager) => Promise<unknown>) => {
      const snapshot = [...ledger.rows];
      try {
        return await cb({} as EntityManager);
      } catch (error) {
        ledger.rows = snapshot;
        throw error;
      }
    },
  } as unknown as DataSource;
  return {
    flow: new TestFlow(dataSource, { publish }, idempotency, ledger),
    ledger,
    publish,
  };
}

const invoice = (targetId: string, amount: number) => ({
  sourceId: 's1',
  targetType: 'INVOICE',
  targetId,
  amount,
});
const garageLine = (amount: number) => ({
  sourceId: 's1',
  targetType: 'GARAGE',
  targetId: 'g1',
  amount,
});
const allocate = (lines: ReturnType<typeof invoice>[]) => ({
  lines,
  reversalIds: [],
});
const meta = (
  idempotencyKey: string | null = 'k1',
  over: Partial<FlowCommandMeta> = {},
): FlowCommandMeta => ({
  actorId: 'u1',
  idempotencyKey,
  dryRun: false,
  note: null,
  ...over,
});
const dry = (key: string | null = null) => meta(key, { dryRun: true });

describe('AbstractNetoffFlowService (hợp đồng lõi)', () => {
  it('cấn một phần vào nhiều đích, trả số dư và phát sự kiện sau commit', async () => {
    const { flow, ledger, publish } = setup();
    const out = await flow.apply(
      allocate([invoice('i1', 70), invoice('i2', 30)]),
      meta(),
    );
    expect(out).toMatchObject({
      operation: 'netoff.apply',
      dryRun: false,
      replayed: false,
      issues: [],
    });
    expect(out.data.created[0]).toEqual({
      id: 'al1',
      source: { type: 'CASHFLOW', id: 's1', code: 'SK1' },
      target: { type: 'INVOICE', id: 'i1', code: 'HD1' },
      amount: 70,
    });
    expect(out.balances.map((b) => [b.ref.code, b.remaining])).toEqual([
      ['SK1', 0],
      ['HD1', 0],
      ['HD2', 40],
    ]);
    expect(ledger.rows).toHaveLength(2);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls[0][0]).toHaveLength(2);
  });

  it('vượt hạn mức thì 400 kèm issues, không ghi và không phát sự kiện', async () => {
    const { flow, ledger, publish } = setup();
    const error = await flow
      .apply(allocate([invoice('i1', 70), invoice('i2', 31)]), meta())
      .catch((e: FlowRejectedException) => e);
    expect(error).toBeInstanceOf(FlowRejectedException);
    expect((error as FlowRejectedException).getResponse()).toMatchObject({
      message: expect.stringContaining('vượt số tiền còn lại'),
      issues: [{ code: 'OVER_SOURCE', ref: { id: 's1' } }],
    });
    expect(ledger.rows).toEqual([]);
    expect(publish).not.toHaveBeenCalled();
  });

  it('gửi lại cùng khóa trả kết quả đã lưu, không ghi và không phát lại', async () => {
    const { flow, ledger, publish } = setup();
    const command = allocate([invoice('i1', 50)]);
    const first = await flow.apply(command, meta());
    const again = await flow.apply(command, meta());
    expect(again).toEqual({ ...first, replayed: true });
    expect(ledger.rows).toHaveLength(1);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('khóa dòng đã có trong sổ của lệnh khác thì 409', async () => {
    const { flow, ledger } = setup();
    await flow.apply(allocate([invoice('i1', 50)]), meta());
    ledger.rows[0].idempotencyKey = 'k2|s1|i1';
    await expect(
      flow.apply(allocate([invoice('i1', 10)]), meta('k2')),
    ).rejects.toThrow(ConflictException);
  });

  it('khóa 100 ký tự vẫn vừa cột khóa của sổ', async () => {
    const { flow, ledger } = setup();
    await flow.apply(allocate([invoice('i1', 50)]), meta('x'.repeat(100)));
    const [prefix, ...ids] = ledger.rows[0].idempotencyKey.split('|');
    expect(prefix).toHaveLength(64);
    expect(ids).toEqual(['s1', 'i1']);
  });

  it('đích garage allOrNothing dùng hạn mức riêng', async () => {
    const { flow } = setup();
    await flow.apply(allocate([invoice('i1', 70), invoice('i2', 30)]), meta());
    await expect(
      flow.apply(allocate([garageLine(90)]), meta('k2')),
    ).rejects.toThrow('phải cấn đủ');
    await expect(
      flow.apply(allocate([garageLine(100)]), meta('k3')),
    ).resolves.toMatchObject({ replayed: false });
  });

  it('đổi số = đảo và ghi mới trong một lệnh; đảo lại lần nữa thì 409', async () => {
    const { flow, ledger } = setup();
    const first = await flow.apply(allocate([invoice('i1', 70)]), meta());
    const id = first.data.created[0].id;
    await flow.apply(
      { lines: [invoice('i1', 40)], reversalIds: [id] },
      meta('k2'),
    );
    expect(await ledger.usedByTarget(null as never, 'INVOICE', ['i1'])).toEqual(
      new Map([['i1', 40]]),
    );
    await expect(flow.reverse([id], meta('k3'))).rejects.toThrow('đã thay đổi');
  });

  it('đảo trả số dư mới, ghi chú là lý do; gửi lại cùng khóa thì replay', async () => {
    const { flow, ledger, publish } = setup();
    const first = await flow.apply(allocate([invoice('i1', 70)]), meta());
    const id = first.data.created[0].id;
    const reverseRows = jest.spyOn(ledger, 'reverse');
    const command = () => flow.reverse([id], meta('k2', { note: 'nhầm HĐ' }));

    const out = await command();
    expect(out).toMatchObject({
      operation: 'netoff.reverse',
      data: { created: [], reversedIds: [id] },
      balances: [
        { ref: { id: 's1' }, used: 0, remaining: 100 },
        { ref: { id: 'i1' }, used: 0, remaining: 70 },
      ],
    });
    expect(reverseRows).toHaveBeenCalledWith(expect.anything(), [id], {
      actorId: 'u1',
      note: 'nhầm HĐ',
    });
    await expect(command()).resolves.toMatchObject({ replayed: true });
    expect(reverseRows).toHaveBeenCalledTimes(1);
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it('chạy thử trả lỗi trong issues, không ghi, không phát, không giữ khóa', async () => {
    const { flow, ledger, publish } = setup();
    const out = await flow.apply(allocate([invoice('i1', 80)]), dry('k1'));
    expect(out).toMatchObject({ dryRun: true, data: { created: [] } });
    expect(out.issues.map((i) => i.code)).toEqual(['OVER_TARGET']);
    expect(out.balances[1].remaining).toBe(-10);

    const first = await flow.apply(allocate([invoice('i1', 70)]), meta());
    expect(first.replayed).toBe(false);
    const change = {
      lines: [invoice('i1', 60)],
      reversalIds: [first.data.created[0].id],
    };
    const before = structuredClone(ledger.rows);
    const preview = await flow.apply(change, dry());
    expect(preview.issues).toEqual([]);
    expect(preview.balances[1]).toMatchObject({ used: 0, remaining: 10 });
    expect(ledger.rows).toEqual(before);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('chạy trong lệnh lớn hơn: sự kiện gom vào lệnh ngoài, lỗi ném ngay', async () => {
    const { flow, publish } = setup();
    const emit = jest.fn();
    const context = (): NetoffContext => ({
      manager: {} as EntityManager,
      emit,
      issues: [],
      dryRun: false,
    });
    const out = await flow.applyWithin(
      context(),
      allocate([invoice('i1', 50)]),
      meta('batch:1'),
      { batchId: 'b1' },
    );
    expect(out.data.created).toHaveLength(1);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(publish).not.toHaveBeenCalled();
    await expect(
      flow.applyWithin(context(), allocate([invoice('i2', 90)]), meta('b')),
    ).rejects.toThrow(FlowRejectedException);
  });

  it('loại đích chưa cắm adapter hoặc thiếu khóa thì từ chối', async () => {
    const { flow } = setup();
    await expect(
      flow.apply(
        allocate([{ ...invoice('i1', 1), targetType: 'DEBT' }]),
        meta(),
      ),
    ).rejects.toThrow('Chưa hỗ trợ');
    await expect(
      flow.apply(allocate([invoice('i1', 1)]), meta(null)),
    ).rejects.toThrow('Idempotency-Key');
  });

  it('cấn tay chặn trên 500 dòng; lô đối chiếu được nới trần', async () => {
    const { flow } = setup();
    const big = allocate(Array.from({ length: 501 }, () => invoice('i1', 1)));

    await expect(flow.apply(big, dry())).rejects.toThrow('Tối đa 500 dòng');
    await expect(flow.apply(big, meta())).rejects.toThrow('Tối đa 500 dòng');
    const out = await flow.apply(big, dry(), {
      maxLines: MAX_NETOFF_BATCH_LINES,
    });
    expect(out.issues.length).toBeGreaterThan(0);
  });
});

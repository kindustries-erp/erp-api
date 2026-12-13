import { DataSource, EntityManager } from 'typeorm';

import type {
  NetoffAllocationRecord,
  NetoffBridgePort,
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
    protected readonly ledger: MemoryLedger,
    protected readonly bridge: NetoffBridgePort | null,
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

function setup(bridge: NetoffBridgePort | null = null) {
  const ledger = new MemoryLedger();
  const publish = jest.fn().mockResolvedValue(undefined);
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
    flow: new TestFlow(dataSource, { publish }, ledger, bridge),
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
const meta = (idempotencyKey = 'k1') => ({ actorId: 'u1', idempotencyKey });

describe('AbstractNetoffFlowService (hợp đồng lõi)', () => {
  it('cấn một phần vào nhiều đích, phát sự kiện sau commit', async () => {
    const { flow, ledger, publish } = setup();
    const out = await flow.execute(
      allocate([invoice('i1', 70), invoice('i2', 30)]),
      meta(),
    );
    expect(out.created).toHaveLength(2);
    expect(ledger.rows).toHaveLength(2);
    expect(publish).toHaveBeenCalledTimes(1);
    expect(publish.mock.calls[0][0]).toHaveLength(2);
  });

  it('vượt hạn mức thì không ghi gì và không phát sự kiện', async () => {
    const { flow, ledger, publish } = setup();
    await expect(
      flow.execute(allocate([invoice('i1', 70), invoice('i2', 31)]), meta()),
    ).rejects.toThrow('vượt số tiền còn lại');
    expect(ledger.rows).toEqual([]);
    expect(publish).not.toHaveBeenCalled();
  });

  it('gửi lại cùng khóa không ghi lần hai; cùng khóa khác số tiền thì 409', async () => {
    const { flow, ledger } = setup();
    await flow.execute(allocate([invoice('i1', 50)]), meta());
    const again = await flow.execute(allocate([invoice('i1', 50)]), meta());
    expect(again.replayed).toBe(true);
    expect(ledger.rows).toHaveLength(1);
    await expect(
      flow.execute(allocate([invoice('i1', 60)]), meta()),
    ).rejects.toThrow('Idempotency-Key');
  });

  it('đích garage allOrNothing dùng hạn mức riêng', async () => {
    const { flow } = setup();
    await flow.execute(
      allocate([invoice('i1', 70), invoice('i2', 30)]),
      meta(),
    );
    await expect(
      flow.execute(allocate([garageLine(90)]), meta('k2')),
    ).rejects.toThrow('phải cấn đủ');
    await expect(
      flow.execute(allocate([garageLine(100)]), meta('k3')),
    ).resolves.toMatchObject({ replayed: false });
  });

  it('đổi số = đảo và ghi mới trong một lệnh; đảo lại lần nữa thì 409', async () => {
    const { flow, ledger } = setup();
    const first = await flow.execute(allocate([invoice('i1', 70)]), meta());
    const id = first.created[0].id;
    await flow.execute(
      { lines: [invoice('i1', 40)], reversalIds: [id] },
      meta('k2'),
    );
    expect(await ledger.usedByTarget(null as never, 'INVOICE', ['i1'])).toEqual(
      new Map([['i1', 40]]),
    );
    await expect(
      flow.execute({ lines: [], reversalIds: [id] }, meta('k3')),
    ).rejects.toThrow('đã thay đổi');
  });

  it('xem trước trả lỗi và không ghi', async () => {
    const { flow, ledger } = setup();
    const out = await flow.preview(allocate([invoice('i1', 80)]));
    expect(out.errors.map((e) => e.code)).toEqual(['OVER_TARGET']);
    expect(ledger.rows).toEqual([]);
  });

  it('kéo dữ liệu cũ trước khi kiểm và soi lại cặp đã chạm', async () => {
    const calls: string[] = [];
    const bridge: NetoffBridgePort = {
      relatedTargetIds: async () => new Map([['INVOICE', ['i2']]]),
      syncBeforeWrite: async (_m, scope) => {
        calls.push(`sync:${scope.targetIds.get('INVOICE')?.join(',')}`);
        return 1;
      },
      mirror: async (_m, pairs) => {
        calls.push(`mirror:${pairs.map((p) => p.targetId).join(',')}`);
      },
    };
    const { flow } = setup(bridge);
    const out = await flow.execute(allocate([invoice('i1', 10)]), meta());
    expect(out.legacySynced).toBe(1);
    expect(calls).toEqual(['sync:i1,i2', 'mirror:i1']);
  });

  it('loại đích chưa cắm adapter thì từ chối', async () => {
    const { flow } = setup();
    await expect(
      flow.execute(
        allocate([{ ...invoice('i1', 1), targetType: 'DEBT' }]),
        meta(),
      ),
    ).rejects.toThrow('Chưa hỗ trợ');
  });

  it('cấn tay chặn trên 500 dòng; lô đối chiếu được nới trần', async () => {
    const { flow } = setup();
    const big = allocate(Array.from({ length: 501 }, () => invoice('i1', 1)));

    await expect(flow.preview(big)).rejects.toThrow('Tối đa 500 dòng');
    await expect(flow.execute(big, meta())).rejects.toThrow('Tối đa 500 dòng');
    const out = await flow.preview(big, {
      maxLines: MAX_NETOFF_BATCH_LINES,
    });
    expect(out.errors.length).toBeGreaterThan(0);
  });
});

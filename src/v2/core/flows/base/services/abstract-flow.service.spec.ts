import { Logger } from '@nestjs/common';
import type { DataSource, EntityManager } from 'typeorm';

import type { IdempotencyClaim } from '@/v2/core/platform/flow-idempotency';
import type { FlowCommandMeta } from '../contracts/flow.contract';
import type { FlowWork } from '../contracts/flow-runner.contract';
import { FlowRejectedException } from '../errors/flow-rejected.exception';
import { issue, toBalance } from '../helpers/flow-contract.helper';
import { AbstractFlow } from './abstract-flow.service';

type Event = { id: string };

const meta = (over: Partial<FlowCommandMeta> = {}): FlowCommandMeta => ({
  actorId: 'u1',
  idempotencyKey: 'k1',
  dryRun: false,
  note: null,
  ...over,
});

/** Transaction giả: ghi lại thứ tự, và trả kho khóa về trạng thái cũ khi rollback. */
function setup() {
  const log: string[] = [];
  let store = new Map<string, unknown>();
  const manager = {} as EntityManager;
  const dataSource = {
    transaction: async (work: (m: EntityManager) => Promise<unknown>) => {
      const before = new Map(store);
      try {
        const result = await work(manager);
        log.push('commit');
        return result;
      } catch (error) {
        store = before;
        log.push('rollback');
        throw error;
      }
    },
  } as unknown as DataSource;
  const events = {
    publish: jest.fn(async (batch: Event[]) => {
      log.push(`publish:${batch.map((e) => e.id).join(',')}`);
    }),
  };
  const keyOf = (c: IdempotencyClaim) => `${c.operation}|${c.key}`;
  const idempotency = {
    claim: jest.fn((_m: EntityManager, c: IdempotencyClaim) =>
      Promise.resolve(store.get(keyOf(c)) ?? null),
    ),
    save: jest.fn((_m: EntityManager, c: IdempotencyClaim, result: unknown) => {
      store.set(keyOf(c), result);
      return Promise.resolve();
    }),
  };

  class TestFlow extends AbstractFlow<Event> {
    protected readonly dataSource = dataSource;
    protected readonly events = events;
    protected readonly idempotency = idempotency;

    exec<T>(
      work: FlowWork<Event, T>,
      over: Partial<FlowCommandMeta> = {},
      operation = 'test.apply',
      payload: unknown = { amount: 1 },
    ) {
      return this.run({ operation, meta: meta(over), payload }, work);
    }

    /** Process ghép hai bước trong một transaction. */
    execNested(
      step: FlowWork<Event, string>,
      after: () => void,
      dryRun = false,
    ) {
      return this.run(
        { operation: 'test.process', meta: meta({ dryRun }), payload: null },
        async (context) => {
          const inner = await this.runWithin(context, step);
          after();
          return inner;
        },
      );
    }
  }
  return { flow: new TestFlow(), log, events, idempotency, manager };
}

const ref = { type: 'INVOICE', id: 'i1', code: 'HD-1' };

describe('AbstractFlow', () => {
  it('commit xong mới phát cả lô sự kiện, trả FlowResult đủ trường', async () => {
    const { flow, log, events, manager } = setup();
    const balance = toBalance(ref, { total: 100, adding: 40 });
    const warning = issue('NO_RULE', 'Chưa có quy tắc', {
      severity: 'warning',
    });
    const result = await flow.exec(async (context) => {
      expect(context.manager).toBe(manager);
      context.emit({ id: 'a' });
      context.emit({ id: 'b' });
      context.issues.push(warning);
      return { data: 7, balances: [balance] };
    });
    expect(result).toEqual({
      operation: 'test.apply',
      dryRun: false,
      replayed: false,
      data: 7,
      balances: [balance],
      issues: [warning],
    });
    expect(log).toEqual(['commit', 'publish:a,b']);
    expect(events.publish).toHaveBeenCalledTimes(1);
  });

  it('không có sự kiện thì không gọi cổng sự kiện', async () => {
    const { flow, events } = setup();
    const result = await flow.exec(async () => ({ data: null }));
    expect(result.balances).toEqual([]);
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('issue error thì rollback và ném 400 {message, issues}, khóa không bị giữ', async () => {
    const { flow, log, events, idempotency } = setup();
    const issues = [
      issue('NO_RULE', 'Cảnh báo', { severity: 'warning' }),
      issue('OVER_TARGET', 'Vượt số còn lại', { ref }),
    ];
    const error = await flow
      .exec(async (context) => {
        context.emit({ id: 'a' });
        context.issues.push(...issues);
        return { data: 1 };
      })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FlowRejectedException);
    const rejected = error as FlowRejectedException;
    expect(rejected.getStatus()).toBe(400);
    expect(rejected.getResponse()).toEqual({
      message: 'Vượt số còn lại',
      issues,
    });
    expect(log).toEqual(['rollback']);
    expect(events.publish).not.toHaveBeenCalled();
    expect(idempotency.save).not.toHaveBeenCalled();
  });

  it('lỗi ném từ work giữ nguyên và không phát sự kiện', async () => {
    const { flow, log, events } = setup();
    const boom = new Error('db');
    await expect(
      flow.exec(async (context) => {
        context.emit({ id: 'a' });
        throw boom;
      }),
    ).rejects.toBe(boom);
    expect(log).toEqual(['rollback']);
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('dryRun rollback, trả cả lỗi và số dư, không đụng khóa, không phát', async () => {
    const { flow, log, events, idempotency } = setup();
    const error = issue('OVER_TARGET', 'Vượt', { ref });
    const balance = toBalance(ref, { total: 10, adding: 20 });
    const result = await flow.exec(
      async (context) => {
        expect(context.dryRun).toBe(true);
        context.emit({ id: 'a' });
        context.issues.push(error);
        return { data: 'x', balances: [balance] };
      },
      { dryRun: true },
    );
    expect(result).toEqual({
      operation: 'test.apply',
      dryRun: true,
      replayed: false,
      data: 'x',
      balances: [balance],
      issues: [error],
    });
    expect(log).toEqual(['rollback']);
    expect(events.publish).not.toHaveBeenCalled();
    expect(idempotency.claim).not.toHaveBeenCalled();
    expect(idempotency.save).not.toHaveBeenCalled();
  });

  it('gửi lại cùng khóa thì trả kết quả cũ, không chạy work, không phát lại', async () => {
    const { flow, events } = setup();
    const work = jest.fn<
      Promise<{ data: number }>,
      [{ emit: (e: Event) => void }]
    >(async (context) => {
      context.emit({ id: 'a' });
      return { data: 1 };
    });
    const first = await flow.exec(work);
    const second = await flow.exec(work);
    expect(second).toEqual({ ...first, replayed: true });
    expect(work).toHaveBeenCalledTimes(1);
    expect(events.publish).toHaveBeenCalledTimes(1);
    await flow.exec(work, {}, 'test.reverse');
    expect(work).toHaveBeenCalledTimes(2);
  });

  it('khóa mang người gửi và dấu nội dung; đổi payload hoặc ghi chú thì đổi dấu', async () => {
    const { flow, idempotency } = setup();
    const work = () => Promise.resolve({ data: 1 });
    await flow.exec(work);
    await flow.exec(work, { idempotencyKey: 'k2' });
    await flow.exec(work, { idempotencyKey: 'k3' }, 'test.apply', {
      amount: 2,
    });
    await flow.exec(work, { idempotencyKey: 'k4', note: 'x' });
    const claims = idempotency.claim.mock.calls.map(([, c]) => c);
    expect(claims[0]).toMatchObject({
      operation: 'test.apply',
      key: 'k1',
      actorId: 'u1',
    });
    expect(claims[1].requestHash).toBe(claims[0].requestHash);
    expect(new Set(claims.map((c) => c.requestHash)).size).toBe(3);
  });

  it('không có khóa (lệnh nội bộ) thì bỏ qua kho khóa', async () => {
    const { flow, idempotency } = setup();
    await flow.exec(async () => ({ data: 1 }), { idempotencyKey: null });
    expect(idempotency.claim).not.toHaveBeenCalled();
    expect(idempotency.save).not.toHaveBeenCalled();
  });

  it('lỗi phát sự kiện chỉ ghi log', async () => {
    const { flow, events } = setup();
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    events.publish.mockRejectedValueOnce(new Error('bus hỏng'));
    const result = await flow.exec(async (context) => {
      context.emit({ id: 'a' });
      return { data: 1 };
    });
    expect(result.data).toBe(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('bus hỏng'));
    warn.mockRestore();
  });

  it('runWithin: bước lỗi dừng lệnh ngoài; chạy thử thì đi tiếp', async () => {
    const { flow, log } = setup();
    const step: FlowWork<Event, string> = async (context) => {
      context.issues.push(issue('E', 'Lỗi bước'));
      return { data: 's' };
    };
    const after = jest.fn();
    await expect(flow.execNested(step, after)).rejects.toBeInstanceOf(
      FlowRejectedException,
    );
    expect(after).not.toHaveBeenCalled();
    const preview = await flow.execNested(step, after, true);
    expect(after).toHaveBeenCalledTimes(1);
    expect(preview.issues).toHaveLength(1);
    expect(log).toEqual(['rollback', 'rollback']);
  });

  it('runWithin gom sự kiện vào lệnh ngoài', async () => {
    const { flow, log } = setup();
    await flow.execNested(async (context) => {
      context.emit({ id: 'inner' });
      return { data: 's' };
    }, jest.fn());
    expect(log).toEqual(['commit', 'publish:inner']);
  });
});

describe('FlowRejectedException', () => {
  it('message nêu 3 lỗi đầu, issues giữ đủ', () => {
    const issues = [1, 2, 3, 4, 5].map((n) => issue('E', `Lỗi ${n}`));
    expect(new FlowRejectedException(issues).getResponse()).toEqual({
      message: 'Lỗi 1; Lỗi 2; Lỗi 3 (và 2 lỗi khác)',
      issues,
    });
  });
});

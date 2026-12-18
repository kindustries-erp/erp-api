import { NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import {
  type FlowCommandMeta,
  FlowRejectedException,
} from '@/v2/core/flows/base';
import type { FlowIdempotencyPort } from '@/v2/core/platform/flow-idempotency';

import type {
  CashflowLinkPair,
  CashflowLinksFlowEventPort,
  CashflowLinkStorePort,
  CashflowLinkTarget,
  CashflowLinkTargetPort,
  CashflowLinkVoucher,
  CashflowLinkVoucherPort,
} from '../contracts/cashflow-links-flow-core.contract';
import {
  AbstractCashflowLinksFlowService,
  MAX_CASHFLOW_LINK_PAIRS,
} from './abstract-cashflow-links-flow.service';

type Guard = (v: CashflowLinkVoucher, t: CashflowLinkTarget) => string | null;

class TestFlow extends AbstractCashflowLinksFlowService {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: CashflowLinksFlowEventPort,
    protected readonly idempotency: FlowIdempotencyPort,
    protected readonly vouchers: CashflowLinkVoucherPort,
    protected readonly targets: CashflowLinkTargetPort,
    protected readonly store: CashflowLinkStorePort,
    private readonly guard: Guard = () => null,
  ) {
    super();
  }

  protected checkPair(v: CashflowLinkVoucher, t: CashflowLinkTarget) {
    return this.guard(v, t);
  }

  link(pairs: CashflowLinkPair[], meta: FlowCommandMeta) {
    return this.linkPairs(pairs, meta, { branchId: null, source: 'MANUAL' });
  }

  unlink(pair: CashflowLinkPair, meta: FlowCommandMeta, branchId = 'b1') {
    return this.unlinkPair(pair, meta, { branchId });
  }
}

const meta: FlowCommandMeta = {
  actorId: 'u1',
  idempotencyKey: 'k1',
  dryRun: false,
  note: 'ghi chú',
};
const ref = (voucherId: string, targetId: string) => ({
  source: { type: 'CASHFLOW', id: voucherId, code: `BNK-${voucherId}` },
  target: { type: 'INVOICE', id: targetId, code: `HD-${targetId}` },
});

const voucher = (id: string): CashflowLinkVoucher => ({
  id,
  voucherCode: `BNK-${id}`,
  direction: 'IN',
  amount: 100,
  transDate: '2026-12-10',
  partnerId: null,
  branchIds: [],
});
const target = (
  id: string,
  blockedReason: string | null = null,
): CashflowLinkTarget => ({
  id,
  code: `HD-${id}`,
  direction: 'IN',
  amount: 100,
  issueDate: '2026-12-01',
  partnerId: null,
  blockedReason,
});

function setup(
  opts: {
    targets?: CashflowLinkTarget[];
    active?: CashflowLinkPair[];
    removed?: boolean;
    guard?: Guard;
  } = {},
) {
  const manager = {} as EntityManager;
  const dataSource = {
    transaction: jest.fn((cb: (m: EntityManager) => Promise<unknown>) =>
      cb(manager),
    ),
  } as unknown as DataSource;
  const publish = jest.fn().mockResolvedValue(undefined);
  const vouchers = {
    lockVouchers: jest.fn((_m: EntityManager, ids: string[]) =>
      Promise.resolve(ids.filter((id) => id !== 'missing').map(voucher)),
    ),
  };
  const targets = {
    documentType: 'INVOICE',
    lockTargets: jest.fn((_m: EntityManager, _ids: string[]) =>
      Promise.resolve(opts.targets ?? [target('t1'), target('t2')]),
    ),
  };
  const store = {
    findActive: jest.fn().mockResolvedValue(opts.active ?? []),
    insert: jest.fn().mockResolvedValue(undefined),
    remove: jest.fn().mockResolvedValue(opts.removed ?? true),
  };
  const saved = new Map<string, unknown>();
  const idempotency: FlowIdempotencyPort = {
    claim: async (_m, c) => saved.get(`${c.operation}|${c.key}`) ?? null,
    save: async (_m, c, result) => {
      saved.set(`${c.operation}|${c.key}`, result);
    },
  };
  const flow = new TestFlow(
    dataSource,
    { publish },
    idempotency,
    vouchers,
    targets,
    store,
    opts.guard,
  );
  return { flow, publish, vouchers, targets, store };
}

describe('AbstractCashflowLinksFlowService', () => {
  const pair = { voucherId: 'v1', targetId: 't1' };

  describe('linkPairs', () => {
    it('gộp cặp trùng, khóa theo thứ tự id, bỏ qua cặp đã link', async () => {
      const { flow, vouchers, targets, store, publish } = setup({
        active: [{ voucherId: 'v1', targetId: 't2' }],
      });
      const out = await flow.link(
        [
          { voucherId: 'v2', targetId: 't1' },
          { voucherId: 'v1', targetId: 't2' },
          { voucherId: 'v2', targetId: 't1' },
        ],
        meta,
      );
      expect(vouchers.lockVouchers.mock.calls[0][1]).toEqual(['v1', 'v2']);
      expect(targets.lockTargets.mock.calls[0][1]).toEqual(['t1', 't2']);
      expect(out).toEqual({
        operation: 'cashflow-links.link',
        dryRun: false,
        replayed: false,
        data: { linked: [ref('v2', 't1')], skipped: [ref('v1', 't2')] },
        balances: [],
        issues: [],
      });
      expect(store.insert).toHaveBeenCalledWith(
        expect.anything(),
        [{ voucherId: 'v2', targetId: 't1' }],
        { actorId: 'u1', note: 'ghi chú', source: 'MANUAL' },
      );
      expect(publish).toHaveBeenCalledTimes(1);
      expect(publish.mock.calls[0][0]).toMatchObject([
        {
          type: 'CASHFLOW_LINKED',
          documentId: 'v2',
          payload: { targetType: 'INVOICE', targetId: 't1' },
        },
      ]);
    });

    it('mọi cặp đã link: không insert, không phát sự kiện', async () => {
      const { flow, store, publish } = setup({ active: [pair] });
      const { data } = await flow.link([pair], meta);
      expect(data).toEqual({ linked: [], skipped: [ref('v1', 't1')] });
      expect(store.insert).not.toHaveBeenCalled();
      expect(publish).not.toHaveBeenCalled();
    });

    it('gửi lại cùng khóa trả kết quả đã lưu, không ghi lần hai', async () => {
      const { flow, store, publish } = setup();
      const first = await flow.link([pair], meta);
      await expect(flow.link([pair], meta)).resolves.toEqual({
        ...first,
        replayed: true,
      });
      expect(store.insert).toHaveBeenCalledTimes(1);
      expect(publish).toHaveBeenCalledTimes(1);
    });

    it('báo đủ mọi đích bị chặn trong issues, không ghi', async () => {
      const { flow, store } = setup({
        targets: [target('t1', 'Hóa đơn đã hủy'), target('t2')],
        guard: (_v, t) => (t.id === 't2' ? 'sai chiều' : null),
      });
      const pairs = [pair, { voucherId: 'v1', targetId: 't2' }];
      const error = await flow
        .link(pairs, meta)
        .catch((e: FlowRejectedException) => e);
      expect((error as FlowRejectedException).getResponse()).toMatchObject({
        message: 'HD-t1: Hóa đơn đã hủy; HD-t2: sai chiều',
        issues: [
          { code: 'BLOCKED_TARGET', ref: ref('v1', 't1').target, rowNumber: 1 },
          { code: 'PAIR_REJECTED', ref: ref('v1', 't2').target, rowNumber: 2 },
        ],
      });
      const dry = await flow.link(pairs, { ...meta, dryRun: true });
      expect(dry.issues).toHaveLength(2);
      expect(store.insert).not.toHaveBeenCalled();
    });

    it('chạy thử trả cặp sẽ link nhưng không phát sự kiện', async () => {
      const { flow, publish } = setup();
      const out = await flow.link([pair], { ...meta, dryRun: true });
      expect(out).toMatchObject({
        dryRun: true,
        data: { linked: [ref('v1', 't1')] },
      });
      expect(publish).not.toHaveBeenCalled();
    });

    it('thiếu dòng tiền hoặc đích: 404', async () => {
      const { flow } = setup();
      await expect(
        flow.link([{ voucherId: 'missing', targetId: 't1' }], meta),
      ).rejects.toBeInstanceOf(NotFoundException);
      const noTarget = setup({ targets: [] });
      await expect(
        noTarget.flow.link([{ voucherId: 'v1', targetId: 't9' }], meta),
      ).rejects.toThrow('Không tìm thấy INVOICE: t9');
    });

    it('đầu vào rỗng hoặc quá giới hạn: 400', async () => {
      const { flow } = setup();
      await expect(flow.link([], meta)).rejects.toBeInstanceOf(
        FlowRejectedException,
      );
      const many = Array.from(
        { length: MAX_CASHFLOW_LINK_PAIRS + 1 },
        (_, i) => ({ voucherId: 'v1', targetId: `t${i}` }),
      );
      await expect(flow.link(many, meta)).rejects.toThrow('Tối đa 200');
    });
  });

  describe('unlinkPair', () => {
    it('khóa dòng tiền theo chi nhánh, xóa mềm và phát sự kiện; gửi lại thì replay', async () => {
      const { flow, vouchers, store, publish } = setup();
      const out = await flow.unlink(pair, meta);
      expect(out).toMatchObject({
        operation: 'cashflow-links.unlink',
        data: { unlinked: ref('v1', 't1') },
      });
      expect(vouchers.lockVouchers.mock.calls[0].slice(1)).toEqual([
        ['v1'],
        'b1',
      ]);
      expect(store.remove).toHaveBeenCalledWith(expect.anything(), pair, {
        actorId: 'u1',
        note: 'ghi chú',
      });
      expect(publish.mock.calls[0][0][0].type).toBe('CASHFLOW_UNLINKED');
      await expect(flow.unlink(pair, meta)).resolves.toMatchObject({
        replayed: true,
      });
      expect(store.remove).toHaveBeenCalledTimes(1);
    });

    it('đích đã xóa vẫn gỡ được, mã là null', async () => {
      const { flow } = setup({ targets: [] });
      const { data } = await flow.unlink(pair, meta);
      expect(data.unlinked.target).toEqual({
        type: 'INVOICE',
        id: 't1',
        code: null,
      });
    });

    it('không có link: 404, không phát sự kiện', async () => {
      const { flow, publish } = setup({ removed: false });
      await expect(flow.unlink(pair, meta)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(publish).not.toHaveBeenCalled();
    });
  });
});

import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import type {
  CashflowLinkMeta,
  CashflowLinkPair,
  CashflowLinkStorePort,
  CashflowLinkTarget,
  CashflowLinkTargetPort,
  CashflowLinkVoucher,
  CashflowLinkVoucherPort,
  CashflowLinksFlowEvent,
  CashflowLinksFlowEventPort,
} from '../contracts/cashflow-links-flow-core.contract';
import {
  AbstractCashflowLinksFlowService,
  MAX_CASHFLOW_LINK_PAIRS,
} from './abstract-cashflow-links-flow.service';

class TestFlow extends AbstractCashflowLinksFlowService {
  constructor(
    protected readonly dataSource: DataSource,
    protected readonly events: CashflowLinksFlowEventPort,
    protected readonly vouchers: CashflowLinkVoucherPort,
    protected readonly targets: CashflowLinkTargetPort,
    protected readonly store: CashflowLinkStorePort,
    private readonly guard?: (
      v: CashflowLinkVoucher,
      t: CashflowLinkTarget,
    ) => void,
  ) {
    super();
  }

  protected assertPair(v: CashflowLinkVoucher, t: CashflowLinkTarget): void {
    this.guard?.(v, t);
  }

  run<T>(
    work: (
      manager: EntityManager,
      emit: (e: CashflowLinksFlowEvent) => void,
    ) => Promise<T>,
  ) {
    return this.runInTransaction(work);
  }

  link(pairs: CashflowLinkPair[], meta: CashflowLinkMeta) {
    return this.linkPairs(pairs, meta);
  }

  unlink(pair: CashflowLinkPair, meta: CashflowLinkMeta) {
    return this.unlinkPair(pair, meta);
  }
}

const event: CashflowLinksFlowEvent = {
  type: 'DONE',
  documentType: 'DOC',
  documentId: 'd1',
};
const meta: CashflowLinkMeta = { actorId: 'u1', branchId: null };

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
    publish?: jest.Mock;
    targets?: CashflowLinkTarget[];
    active?: CashflowLinkPair[];
    removed?: boolean;
    guard?: (v: CashflowLinkVoucher, t: CashflowLinkTarget) => void;
  } = {},
) {
  const manager = {} as EntityManager;
  const dataSource = {
    transaction: jest.fn((cb: (m: EntityManager) => Promise<unknown>) =>
      cb(manager),
    ),
  } as unknown as DataSource;
  const publish = opts.publish ?? jest.fn().mockResolvedValue(undefined);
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
  const flow = new TestFlow(
    dataSource,
    { publish },
    vouchers,
    targets,
    store,
    opts.guard,
  );
  return { flow, publish, vouchers, targets, store };
}

describe('AbstractCashflowLinksFlowService', () => {
  describe('runInTransaction', () => {
    it('phát sự kiện sau khi commit', async () => {
      const { flow, publish } = setup();
      const out = await flow.run(async (_m, emit) => {
        emit(event);
        expect(publish).not.toHaveBeenCalled();
        return 'ok';
      });
      expect(out).toBe('ok');
      expect(publish).toHaveBeenCalledWith(event);
    });

    it('rollback thì không phát sự kiện nào', async () => {
      const { flow, publish } = setup();
      await expect(
        flow.run(async (_m, emit) => {
          emit(event);
          throw new Error('lỗi bước giữa');
        }),
      ).rejects.toThrow('lỗi bước giữa');
      expect(publish).not.toHaveBeenCalled();
    });

    it('lỗi phát sự kiện chỉ ghi log, kết quả đã commit vẫn trả về', async () => {
      const { flow } = setup({
        publish: jest.fn().mockRejectedValue(new Error('hết hạn')),
      });
      await expect(
        flow.run(async (_m, emit) => {
          emit(event);
          return 'ok';
        }),
      ).resolves.toBe('ok');
    });
  });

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
      expect(out.linked).toEqual([{ voucherId: 'v2', targetId: 't1' }]);
      expect(out.skipped).toEqual([{ voucherId: 'v1', targetId: 't2' }]);
      expect(store.insert).toHaveBeenCalledWith(
        expect.anything(),
        out.linked,
        meta,
      );
      expect(publish).toHaveBeenCalledTimes(1);
      expect(publish.mock.calls[0][0]).toMatchObject({
        type: 'CASHFLOW_LINKED',
        documentId: 'v2',
        payload: { targetType: 'INVOICE', targetId: 't1' },
      });
    });

    it('mọi cặp đã link: không insert, không phát sự kiện', async () => {
      const pair = { voucherId: 'v1', targetId: 't1' };
      const { flow, store, publish } = setup({ active: [pair] });
      await expect(flow.link([pair], meta)).resolves.toEqual({
        linked: [],
        skipped: [pair],
      });
      expect(store.insert).not.toHaveBeenCalled();
      expect(publish).not.toHaveBeenCalled();
    });

    it('chặn đích bị khóa (blockedReason)', async () => {
      const { flow, store } = setup({
        targets: [target('t1', 'Hóa đơn đã hủy')],
      });
      await expect(
        flow.link([{ voucherId: 'v1', targetId: 't1' }], meta),
      ).rejects.toThrow('HD-t1: Hóa đơn đã hủy');
      expect(store.insert).not.toHaveBeenCalled();
    });

    it('hook assertPair của lớp con chặn được cặp', async () => {
      const { flow } = setup({
        guard: () => {
          throw new BadRequestException('sai chiều');
        },
      });
      await expect(
        flow.link([{ voucherId: 'v1', targetId: 't1' }], meta),
      ).rejects.toThrow('sai chiều');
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
        BadRequestException,
      );
      const many = Array.from(
        { length: MAX_CASHFLOW_LINK_PAIRS + 1 },
        (_, i) => ({
          voucherId: 'v1',
          targetId: `t${i}`,
        }),
      );
      await expect(flow.link(many, meta)).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });
  });

  describe('unlinkPair', () => {
    it('khóa dòng tiền theo phạm vi chi nhánh, xóa mềm và phát sự kiện', async () => {
      const { flow, vouchers, store, publish } = setup();
      const pair = { voucherId: 'v1', targetId: 't1' };
      await expect(
        flow.unlink(pair, { ...meta, branchId: 'b1' }),
      ).resolves.toEqual(pair);
      expect(vouchers.lockVouchers.mock.calls[0].slice(1)).toEqual([
        ['v1'],
        'b1',
      ]);
      expect(store.remove).toHaveBeenCalled();
      expect(publish.mock.calls[0][0].type).toBe('CASHFLOW_UNLINKED');
    });

    it('không có link: 404, không phát sự kiện', async () => {
      const { flow, publish } = setup({ removed: false });
      await expect(
        flow.unlink({ voucherId: 'v1', targetId: 't1' }, meta),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(publish).not.toHaveBeenCalled();
    });
  });
});

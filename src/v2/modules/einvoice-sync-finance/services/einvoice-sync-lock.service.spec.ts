import { ConflictException } from '@nestjs/common';

import { EinvoiceSyncLock, lockKey } from './einvoice-sync-lock.service';

function setup(ok: boolean) {
  const runner = {
    connect: jest.fn(),
    release: jest.fn(),
    query: jest.fn(async () => [{ ok }]),
  };
  const lock = new EinvoiceSyncLock({ createQueryRunner: () => runner } as any);
  return { lock, runner };
}

describe('EinvoiceSyncLock', () => {
  it('lấy được khóa: giữ kết nối đến khi release, release lần hai không làm gì', async () => {
    const { lock, runner } = setup(true);
    const release = await lock.acquire('IN');
    expect(runner.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_try_advisory_lock'),
      [lockKey('IN')],
    );
    expect(runner.release).not.toHaveBeenCalled();
    await release();
    await release();
    expect(runner.query).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_unlock'),
      [lockKey('IN')],
    );
    expect(runner.release).toHaveBeenCalledTimes(1);
  });

  it('khóa đang bị giữ: 409 INVOICE_SYNC_RUNNING và trả kết nối', async () => {
    const { lock, runner } = setup(false);
    const err = await lock.acquire('OUT').catch((e) => e);
    expect(err).toBeInstanceOf(ConflictException);
    expect(err.getResponse().code).toBe('INVOICE_SYNC_RUNNING');
    expect(runner.release).toHaveBeenCalledTimes(1);
  });

  it('409 kèm runId của lượt đang giữ khóa trong tiến trình này, nhả khóa thì quên runId (F2)', async () => {
    const query = jest.fn();
    const runner = { connect: jest.fn(), release: jest.fn(), query };
    const lock = new EinvoiceSyncLock({
      createQueryRunner: () => runner,
    } as any);
    query.mockResolvedValueOnce([{ ok: true }]);
    const release = await lock.acquireKey('k', 'bận', 'run-hook');

    query.mockResolvedValueOnce([{ ok: false }]);
    const err = await lock.acquireKey('k', 'bận', 'run-2').catch((e) => e);
    expect(err.getResponse()).toEqual({
      code: 'INVOICE_SYNC_RUNNING',
      message: 'bận',
      runId: 'run-hook',
    });

    query.mockResolvedValue([{ ok: false }]);
    await release();
    const err2 = await lock.acquireKey('k', 'bận').catch((e) => e);
    expect(err2.getResponse().runId).toBeUndefined();
  });
});

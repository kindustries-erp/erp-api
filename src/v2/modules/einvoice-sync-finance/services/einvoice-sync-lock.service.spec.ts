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
});

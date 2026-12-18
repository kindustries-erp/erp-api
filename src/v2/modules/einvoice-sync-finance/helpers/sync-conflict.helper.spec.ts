import { BadRequestException, ConflictException } from '@nestjs/common';

import { INVOICE_SYNC_RUNNING } from '../services/einvoice-sync-lock.service';
import { withRunningRunId } from './sync-conflict.helper';

describe('withRunningRunId', () => {
  const lookup = { findRunningId: jest.fn().mockResolvedValue('r-busy') };

  it('trả kết quả khi chạy được', async () => {
    await expect(
      withRunningRunId(async () => 1, lookup, ['gdt-range'], 'IN'),
    ).resolves.toBe(1);
  });

  it('409 khác mã đang chạy hoặc lỗi khác thì ném nguyên', async () => {
    const other = new ConflictException({ code: 'OTHER' });
    await expect(
      withRunningRunId(() => Promise.reject(other), lookup, [], 'IN'),
    ).rejects.toBe(other);
    const bad = new BadRequestException('x');
    await expect(
      withRunningRunId(() => Promise.reject(bad), lookup, [], 'IN'),
    ).rejects.toBe(bad);
  });

  it('không tra được runId thì vẫn 409 với runId null', async () => {
    lookup.findRunningId.mockRejectedValueOnce(new Error('db'));
    const err = await withRunningRunId(
      () =>
        Promise.reject(
          new ConflictException({ code: INVOICE_SYNC_RUNNING, message: 'm' }),
        ),
      lookup,
      ['original-pdf'],
      'OUT',
    ).catch((e) => e);
    expect(err.getResponse()).toEqual({
      code: INVOICE_SYNC_RUNNING,
      message: 'm',
      runId: null,
    });
  });

  it('409 đã có runId từ khóa thì giữ nguyên, không tra bảng lượt (F2)', async () => {
    lookup.findRunningId.mockClear();
    const err = await withRunningRunId(
      () =>
        Promise.reject(
          new ConflictException({
            code: INVOICE_SYNC_RUNNING,
            message: 'm',
            runId: 'r-hook',
          }),
        ),
      lookup,
      ['original-pdf'],
      'IN',
    ).catch((e) => e);
    expect(err.getResponse().runId).toBe('r-hook');
    expect(lookup.findRunningId).not.toHaveBeenCalled();
  });
});

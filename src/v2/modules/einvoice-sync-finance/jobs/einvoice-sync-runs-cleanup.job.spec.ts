import type { DataSource } from 'typeorm';

import {
  EINVOICE_SYNC_RUNS_CLEANUP_JOB_NAME,
  EinvoiceSyncRunsCleanupJob,
} from './einvoice-sync-runs-cleanup.job';

describe('EinvoiceSyncRunsCleanupJob', () => {
  it('xóa lượt đã kết thúc cũ hơn 30 ngày, giữ lượt đang chạy', async () => {
    const query = jest.fn().mockResolvedValue([[], 4]);
    const job = new EinvoiceSyncRunsCleanupJob({
      query,
    } as unknown as DataSource);

    const deleted = await job.run(new Date('2026-12-31T00:00:00Z'));

    expect(job.jobName).toBe(EINVOICE_SYNC_RUNS_CLEANUP_JOB_NAME);
    expect(deleted).toBe(4);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain(`"status" <> 'running'`);
    expect((params[0] as Date).toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });
});

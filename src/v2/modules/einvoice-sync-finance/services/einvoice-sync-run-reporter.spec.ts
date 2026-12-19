import {
  EinvoiceSyncProgress,
  type EinvoiceSyncProgressEvent,
} from './einvoice-sync-progress.service';
import { EinvoiceSyncRunReporter } from './einvoice-sync-run-reporter';

describe('EinvoiceSyncRunReporter', () => {
  const collect = (progress: EinvoiceSyncProgress) => {
    const events: EinvoiceSyncProgressEvent[] = [];
    progress.progress$.subscribe((e) => events.push(e));
    return events;
  };

  it('gắn runId, seq tăng dần, kind/trigger/startedBy và giữ current/total gần nhất', () => {
    const progress = new EinvoiceSyncProgress();
    const events = collect(progress);
    const run = new EinvoiceSyncRunReporter(progress, 'bulk', 'IN', 'run-1', {
      kind: 'gdt-range',
      trigger: 'manual',
      startedBy: 'user-1',
    });

    run.line({ stage: 'list', message: 'a', current: 1, total: 5 });
    run.line({ stage: 'detail', message: 'b' });
    run.finish('xong');

    expect(events.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(events[1]).toMatchObject({
      runId: 'run-1',
      kind: 'gdt-range',
      trigger: 'manual',
      startedBy: 'user-1',
      current: 1,
      total: 5,
      completed: false,
    });
    expect(events[2]).toMatchObject({ stage: 'done', completed: true });
    expect(typeof events[0].at).toBe('string');
  });

  it('hai reporter cùng runId (hook) dùng chung bộ đếm seq', () => {
    const progress = new EinvoiceSyncProgress();
    const events = collect(progress);
    new EinvoiceSyncRunReporter(progress, 'bulk', 'IN', 'run-2').line({
      stage: 'list',
      message: 'a',
    });
    new EinvoiceSyncRunReporter(progress, 'original-pdf', 'IN', 'run-2', {
      kind: 'original-pdf',
      trigger: 'hook',
    }).line({ stage: 'pdf', message: 'b' });
    new EinvoiceSyncRunReporter(progress, 'bulk', 'IN', 'run-3').line({
      stage: 'list',
      message: 'c',
    });

    expect(events.map((e) => [e.runId, e.seq])).toEqual([
      ['run-2', 1],
      ['run-2', 2],
      ['run-3', 1],
    ]);
  });

  it('không có runId truyền vào thì tự sinh uuid', () => {
    const progress = new EinvoiceSyncProgress();
    const run = new EinvoiceSyncRunReporter(progress, 'bulk');
    expect(run.runId).toMatch(/^[0-9a-f-]{36}$/);
  });
});

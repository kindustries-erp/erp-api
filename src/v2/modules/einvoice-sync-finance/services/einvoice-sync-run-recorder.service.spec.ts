import type { DataSource } from 'typeorm';

import { EinvoiceSyncProgress } from './einvoice-sync-progress.service';
import {
  EinvoiceSyncRunRecorder,
  RUN_FLUSH_MAX_LINES,
} from './einvoice-sync-run-recorder.service';
import { EinvoiceSyncRunReporter } from './einvoice-sync-run-reporter';

const setup = (txError?: Error) => {
  const managerQuery = jest.fn().mockResolvedValue([]);
  const query = jest.fn().mockResolvedValue([[], 2]);
  const dataSource = {
    query,
    transaction: jest.fn(async (fn: (m: unknown) => Promise<void>) => {
      if (txError) throw txError;
      return fn({ query: managerQuery });
    }),
  } as unknown as DataSource;
  const progress = new EinvoiceSyncProgress();
  const recorder = new EinvoiceSyncRunRecorder(dataSource, progress);
  progress.progress$.subscribe((e) => recorder.record(e));
  return { recorder, progress, managerQuery, query, dataSource };
};

const sqlOf = (mock: jest.Mock, i: number) => mock.mock.calls[i][0] as string;
const paramsOf = (mock: jest.Mock, i: number) =>
  mock.mock.calls[i][1] as unknown[];

describe('EinvoiceSyncRunRecorder', () => {
  it('ghi một dòng lượt (upsert) và các dòng log theo seq khi flush', async () => {
    const { recorder, progress, managerQuery } = setup();
    const run = new EinvoiceSyncRunReporter(progress, 'bulk', 'OUT', 'r1', {
      kind: 'gdt-range',
      trigger: 'manual',
      startedBy: 'u1',
    });
    run.line({ stage: 'list', message: 'Trang 1', current: 1, total: 3 });
    run.line({ stage: 'detail', message: 'HĐ 1', currentItem: 'HĐ 1' });
    await recorder.flush();

    expect(managerQuery).toHaveBeenCalledTimes(2);
    expect(sqlOf(managerQuery, 0)).toContain(
      'INSERT INTO "einvoice_sync_runs_finance"',
    );
    expect(sqlOf(managerQuery, 0)).toContain('ON CONFLICT ("id") DO UPDATE');
    expect(paramsOf(managerQuery, 0).slice(0, 11)).toEqual([
      'r1',
      'gdt-range',
      'OUT',
      'manual',
      'running',
      1,
      3,
      'HĐ 1',
      'HĐ 1',
      2,
      'u1',
    ]);
    expect(sqlOf(managerQuery, 1)).toContain(
      'INSERT INTO "einvoice_sync_run_lines_finance"',
    );
    expect(sqlOf(managerQuery, 1)).toContain(
      'ON CONFLICT ("run_id", "seq") DO NOTHING',
    );
    const lineParams = paramsOf(managerQuery, 1);
    expect(lineParams).toHaveLength(20);
    expect([lineParams[1], lineParams[11]]).toEqual([1, 2]);
  });

  it('dòng kết thúc chốt trạng thái done/error và tự flush', async () => {
    const { recorder, progress, managerQuery } = setup();
    new EinvoiceSyncRunReporter(progress, 'xml-import', 'IN', 'r2').finish(
      'Lỗi',
      'error',
    );
    await recorder.flush();
    const params = paramsOf(managerQuery, 0);
    expect(params[1]).toBe('xml-import');
    expect(params[4]).toBe('error');
    expect(params[12]).not.toBeNull();
  });

  it('bỏ qua sự kiện không có runId', async () => {
    const { recorder, progress, managerQuery } = setup();
    progress.emit({
      type: 'bulk',
      total: 0,
      current: 0,
      message: 'x',
      completed: false,
    });
    await recorder.flush();
    expect(managerQuery).not.toHaveBeenCalled();
  });

  it(`dồn đủ ${RUN_FLUSH_MAX_LINES} dòng thì tự ghi`, async () => {
    const { recorder, progress, dataSource } = setup();
    const run = new EinvoiceSyncRunReporter(progress, 'bulk', 'IN', 'r3');
    for (let i = 0; i < RUN_FLUSH_MAX_LINES; i += 1)
      run.line({ stage: 'detail', message: `${i}` });
    await recorder.flush();
    expect(dataSource.transaction).toHaveBeenCalled();
  });

  it('lỗi ghi DB chỉ log, không ném ra ngoài', async () => {
    const { recorder, progress } = setup(new Error('db down'));
    new EinvoiceSyncRunReporter(progress, 'bulk', 'IN', 'r4').line({
      stage: 'list',
      message: 'a',
    });
    await expect(recorder.flush()).resolves.toBeUndefined();
  });

  it('khởi động: đánh dấu interrupted các lượt running của tiến trình trước', async () => {
    const { recorder, query } = setup();
    await recorder.onApplicationBootstrap();
    expect(sqlOf(query, 0)).toContain(`SET "status" = 'interrupted'`);
    expect(sqlOf(query, 0)).toContain('"heartbeat_at" < $1');
    expect(paramsOf(query, 0)[0]).toBeInstanceOf(Date);
  });

  it('quét định kỳ đánh dấu lượt không có dòng mới quá lâu', async () => {
    const { recorder, query } = setup();
    await recorder.sweepStale();
    expect(sqlOf(query, 0)).toContain(`interval '5 minutes'`);
    expect(paramsOf(query, 0)[0]).toEqual([]);
  });

  it('quét định kỳ bỏ qua lượt còn chạy trong tiến trình này (F1)', async () => {
    const { recorder, progress, query } = setup();
    new EinvoiceSyncRunReporter(progress, 'original-pdf', 'IN', 'live').line({
      stage: 'pdf',
      message: 'đang tải chậm',
    });
    await recorder.sweepStale();
    expect(sqlOf(query, 0)).toContain('NOT ("id"::text = ANY($1::text[]))');
    expect(paramsOf(query, 0)[0]).toEqual(['live']);
  });

  it('lượt đã bị đánh dấu interrupted mà còn phát dòng thì quay về running', async () => {
    const { recorder, progress, managerQuery } = setup();
    new EinvoiceSyncRunReporter(progress, 'bulk', 'IN', 'r9').line({
      stage: 'list',
      message: 'a',
    });
    await recorder.flush();
    const sql = sqlOf(managerQuery, 0);
    expect(sql).toContain(`WHEN r."status" = 'interrupted' THEN 'running'`);
    expect(sql).toContain(
      `WHEN EXCLUDED."status" = 'running' AND r."status" = 'interrupted' THEN NULL`,
    );
  });

  it('giữ lượt đang chạy trong bộ nhớ theo loại và chiều, bỏ khi lượt kết thúc', () => {
    const { recorder } = setup();
    const ev = (runId: string, over: Record<string, unknown> = {}) =>
      ({
        processId: 'p',
        type: 'bulk',
        runId,
        seq: 1,
        total: 0,
        current: 0,
        message: 'm',
        completed: false,
        direction: 'IN',
        ...over,
      }) as never;
    recorder.record(ev('a', { kind: 'gdt-range' }));
    recorder.record(ev('b', { kind: 'original-pdf', direction: 'OUT' }));
    recorder.record(ev('c', { kind: 'xml-refetch' }));
    expect(recorder.activeRunId(['gdt-range', 'xml-refetch'], 'IN')).toBe('c');
    expect(recorder.activeRunId(['original-pdf'], 'IN')).toBeNull();
    recorder.record(ev('c', { seq: 2, completed: true }));
    expect(recorder.activeRunId(['gdt-range', 'xml-refetch'], 'IN')).toBe('a');
    // Sự kiện thiếu kind: suy từ type
    recorder.record(ev('d', { type: 'original-pdf', direction: 'OUT' }));
    expect(recorder.activeRunId(['original-pdf'], 'OUT')).toBe('d');
  });
});

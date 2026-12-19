import { NotFoundException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { EinvoiceSyncRunsQuery } from './einvoice-sync-runs.query';
import type { EinvoiceSyncRunRecorder } from './einvoice-sync-run-recorder.service';

const runRow = {
  id: 'r1',
  kind: 'gdt-range',
  direction: 'OUT',
  trigger: 'manual',
  status: 'running',
  current: 3,
  total: 10,
  last_message: 'HĐ 3',
  current_item: 'HĐ 3 · C26TGA',
  last_seq: 12,
  started_by: 'u1',
  started_by_name: 'Kế toán A',
  started_at: '2026-12-18T06:00:00.000Z',
  finished_at: null,
  heartbeat_at: '2026-12-18T06:01:00.000Z',
};

const setup = (...results: unknown[]) => {
  const query = jest.fn();
  results.forEach((r) => query.mockResolvedValueOnce(r));
  return {
    query,
    svc: new EinvoiceSyncRunsQuery(
      { query } as unknown as DataSource,
      { activeRunId: () => null } as unknown as EinvoiceSyncRunRecorder,
    ),
  };
};

describe('EinvoiceSyncRunsQuery', () => {
  it('list: lọc theo status/kind/direction, trả { items, pagination } kèm tên người chạy', async () => {
    const { svc, query } = setup([{ total: 1 }], [runRow]);
    const res = await svc.list({
      status: 'running',
      direction: 'OUT',
      page: 1,
      pageSize: 20,
    });

    expect(query.mock.calls[0][0]).toContain(
      'r."status" = $1 AND r."direction" = $2',
    );
    expect(query.mock.calls[1][1]).toEqual(['running', 'OUT', 20, 0]);
    expect(res.items[0]).toMatchObject({
      id: 'r1',
      status: 'running',
      lastSeq: 12,
      startedByName: 'Kế toán A',
      finishedAt: null,
    });
    expect(res.pagination).toMatchObject({ page: 1, pageSize: 20, total: 1 });
  });

  it('findOne: không có thì 404', async () => {
    const { svc } = setup([]);
    await expect(svc.findOne('x')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lines: lấy dòng sau afterSeq theo seq tăng dần', async () => {
    const line = {
      seq: 5,
      stage: 'detail',
      level: 'info',
      message: 'Tải chi tiết',
      current_item: null,
      invoice_id: null,
      current: 2,
      total: 10,
      created_at: '2026-12-18T06:00:05.000Z',
    };
    const { svc, query } = setup([runRow], [{ total: 1 }], [line]);
    const res = await svc.lines('r1', { afterSeq: 4, pageSize: 100 });

    expect(query.mock.calls[2][0]).toContain('"seq" > $2');
    expect(query.mock.calls[2][0]).toContain('ORDER BY "seq" ASC');
    expect(query.mock.calls[2][1]).toEqual(['r1', 4, 100]);
    expect(res.items).toEqual([
      expect.objectContaining({ seq: 5, stage: 'detail' }),
    ]);
  });

  it('findRunningId: trả lượt đang chạy mới nhất hoặc null', async () => {
    const { svc } = setup([{ id: 'r9' }], []);
    await expect(
      svc.findRunningId(['gdt-range', 'xml-refetch'], 'IN'),
    ).resolves.toBe('r9');
    await expect(svc.findRunningId(['original-pdf'], 'IN')).resolves.toBeNull();
  });

  it('findRunningId hỏi bộ nhớ recorder trước DB', async () => {
    const query = jest.fn();
    const recorder = { activeRunId: jest.fn().mockReturnValue('live-1') };
    const svc = new EinvoiceSyncRunsQuery(
      { query } as unknown as DataSource,
      recorder as unknown as EinvoiceSyncRunRecorder,
    );
    await expect(svc.findRunningId(['gdt-range'], 'OUT')).resolves.toBe(
      'live-1',
    );
    expect(query).not.toHaveBeenCalled();
  });
});

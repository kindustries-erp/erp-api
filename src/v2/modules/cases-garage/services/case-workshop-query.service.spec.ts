import { CaseStatus } from '../entities/case-garage.enums';
import { CaseProgressLogKind } from '../entities/case-progress.enums';
import { CaseWorkshopQueryService } from './case-workshop-query.service';

const NOW = new Date('2026-11-24T10:00:00.000Z');

function make() {
  const openRows = [
    {
      caseId: 'c1',
      kind: CaseProgressLogKind.STAGE,
      stage: 'PAINTING',
      workerName: 'Thợ A',
      startedAt: new Date('2026-11-24T09:00:00.000Z'),
      endedAt: null,
    },
  ];
  const noteRows = [
    {
      caseId: 'c1',
      kind: CaseProgressLogKind.NOTE,
      note: 'Đã gọi khách',
      startedAt: new Date('2026-11-24T09:30:00.000Z'),
    },
  ];
  const builders: Record<string, jest.Mock>[] = [];
  const qb = () => {
    const b: Record<string, jest.Mock> = {};
    for (const m of [
      'distinctOn',
      'where',
      'andWhere',
      'orderBy',
      'addOrderBy',
    ]) {
      b[m] = jest.fn().mockReturnValue(b);
    }
    b.getMany = jest.fn(async () =>
      b.distinctOn.mock.calls.length ? noteRows : openRows,
    );
    builders.push(b);
    return b;
  };
  const find = jest.fn().mockResolvedValue([
    {
      id: 'l2',
      caseId: 'c1',
      kind: CaseProgressLogKind.STAGE,
      stage: 'PAINTING',
      startedAt: new Date('2026-11-24T09:00:00.000Z'),
      endedAt: null,
    },
  ]);
  const receptionRows = [
    {
      id: 'r1',
      reception_no: 'TN-0001',
      status: 'RECEIVED',
      license_plate: '51A12345',
      customer_name: 'Khách A',
      vehicle_brand_name: 'Toyota',
      vehicle_model_name: null,
      customer_request: 'Thay dầu',
      received_at: new Date('2026-11-24T08:30:00.000Z'),
      created_at: new Date('2026-11-24T08:00:00.000Z'),
    },
  ];
  const query = jest.fn().mockResolvedValue(receptionRows);
  const ds = {
    manager: {},
    query,
    getRepository: () => ({ createQueryBuilder: qb, find }),
  };
  const progress = {
    findPage: jest.fn().mockResolvedValue({
      items: [
        {
          id: 'c1',
          status: CaseStatus.IN_PROGRESS,
          receivedAt: '2026-11-24T08:00:00.000Z',
          startedAt: null,
          completedAt: null,
          workshopTrackedAt: null,
          origin: 'NATIVE',
        },
        {
          id: 'c2',
          status: CaseStatus.INTAKE,
          receivedAt: null,
          startedAt: null,
          completedAt: null,
          workshopTrackedAt: null,
          origin: 'NATIVE',
        },
      ],
      pagination: { page: 1, pageSize: 200, total: 2, totalPages: 1 },
    }),
  };
  const cases = { findOwned: jest.fn().mockResolvedValue({ id: 'c1' }) };
  return {
    svc: new CaseWorkshopQueryService(
      ds as never,
      progress as never,
      cases as never,
    ),
    progress,
    cases,
    find,
    builders,
    query,
  };
}

describe('CaseWorkshopQueryService', () => {
  it('board: lấy mọi status, xe đã xong trong 7 ngày mặc định, ghép công đoạn mở và ghi chú mới nhất', async () => {
    const { svc, progress } = make();
    const res = await svc.board('B1', { search: '51A' }, NOW);
    const [branch, q, now, opts] = progress.findPage.mock.calls[0];
    expect(branch).toBe('B1');
    expect(q).toMatchObject({
      status: 'ALL',
      page: 1,
      pageSize: 200,
      search: '51A',
    });
    expect(now).toBe(NOW);
    expect(opts.finishedSince).toEqual(new Date('2026-11-17T10:00:00.000Z'));
    expect(opts.trackedOnly).toBe(true);
    expect(res.items[0]).toMatchObject({
      id: 'c1',
      stageStartedAt: '2026-11-24T09:00:00.000Z',
      stageElapsedMinutes: 60,
      totalElapsedMinutes: 120,
      stageWorkerName: 'Thợ A',
      lastNote: 'Đã gọi khách',
    });
    expect(res.items[1]).toMatchObject({
      id: 'c2',
      stageStartedAt: null,
      lastNote: null,
    });
    expect(res.pagination.total).toBe(2);
  });

  it('board: chuyển bộ lọc phân loại và chi nhánh không bắt buộc xuống truy vấn tiến độ', async () => {
    const { svc, progress } = make();
    await svc.board(undefined, { classification: 'OJ' }, NOW);
    const [branch, q] = progress.findPage.mock.calls[0];
    expect(branch).toBeUndefined();
    expect(q).toMatchObject({ status: 'ALL', classification: 'OJ' });
  });

  it('board: kèm phiếu tiếp nhận chưa gắn phiếu dịch vụ (nháp hoặc đã nhận), tìm theo số phiếu/biển số/khách', async () => {
    const { svc, query } = make();
    const res = await svc.board('B1', { search: ' 51A ' }, NOW);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('case_id IS NULL');
    expect(sql).toContain("status IN ('DRAFT', 'RECEIVED')");
    expect(sql).toContain('is_deleted = false');
    expect(sql).toContain('reception_no ILIKE $1');
    expect(params).toEqual(['%51A%']);
    expect(res.receptions).toEqual([
      expect.objectContaining({
        id: 'r1',
        receptionNo: 'TN-0001',
        status: 'RECEIVED',
        receivedAt: '2026-11-24T08:30:00.000Z',
        elapsedMinutes: 90,
      }),
    ]);
  });

  it('board: phiếu tiếp nhận chưa nhận xe tính thời gian từ lúc lập; không tìm kiếm thì tham số null', async () => {
    const { svc, query } = make();
    query.mockResolvedValueOnce([
      {
        id: 'r2',
        reception_no: 'TN-0002',
        status: 'DRAFT',
        license_plate: '30A1',
        customer_name: 'B',
        vehicle_brand_name: null,
        vehicle_model_name: null,
        customer_request: null,
        received_at: null,
        created_at: new Date('2026-11-24T09:45:00.000Z'),
      },
    ]);
    const res = await svc.board(undefined, {}, NOW);
    expect(query.mock.calls[0][1]).toEqual([null]);
    expect(res.receptions[0]).toMatchObject({
      receivedAt: null,
      elapsedMinutes: 15,
    });
  });

  it('board: đang lọc phân loại thì không lấy phiếu tiếp nhận', async () => {
    const { svc, query } = make();
    const res = await svc.board('B1', { classification: 'OJ' }, NOW);
    expect(query).not.toHaveBeenCalled();
    expect(res.receptions).toEqual([]);
  });

  it('board: finishedDays tùy chỉnh', async () => {
    const { svc, progress } = make();
    await svc.board('B1', { finishedDays: 1 }, NOW);
    expect(progress.findPage.mock.calls[0][3].finishedSince).toEqual(
      new Date('2026-11-23T10:00:00.000Z'),
    );
  });

  it('timeline: kiểm xe thuộc chi nhánh, lọc đã xóa, mới nhất trước', async () => {
    const { svc, cases, find } = make();
    const items = await svc.timeline('B1', 'c1', NOW);
    expect(cases.findOwned).toHaveBeenCalledWith({}, 'B1', 'c1');
    expect(find.mock.calls[0][0]).toMatchObject({
      where: { caseId: 'c1', isDeleted: false },
      order: { startedAt: 'DESC' },
    });
    expect(items[0]).toMatchObject({ id: 'l2', durationMinutes: 60 });
  });
});

import { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';
import { CaseIntakeService } from './case-intake.service';

const intakeCase = (over: Partial<CaseGarage> = {}) =>
  ({
    id: 'k-intake',
    caseCode: 'GR-PDV2612-0007',
    licensePlate: '51G-123.45',
    origin: CaseOrigin.NATIVE,
    status: CaseStatus.INTAKE,
    workshopTrackedAt: new Date(),
    extraData: { reception: { id: 'r1', receptionNo: 'TN-1' }, keep: 1 },
    ...over,
  }) as CaseGarage;

function make(open: CaseGarage | null = null, byId: CaseGarage | null = null) {
  const qb: Record<string, jest.Mock> = {};
  for (const k of ['where', 'andWhere', 'orderBy', 'setLock'])
    qb[k] = jest.fn().mockReturnValue(qb);
  qb.getOne = jest.fn().mockResolvedValue(open);
  const m = {
    query: jest.fn().mockResolvedValue(undefined),
    findOne: jest.fn().mockResolvedValue(byId),
    getRepository: () => ({ createQueryBuilder: () => qb }),
  };
  const ds = { transaction: (cb: (x: unknown) => unknown) => cb(m) };
  const cases = {
    create: jest.fn(async (_b, dto, _a, _m, status = CaseStatus.QUOTED) => ({
      id: 'k-new',
      caseCode: 'GR-PDV2612-0100',
      licensePlate: dto.licensePlate,
      status,
    })),
    update: jest.fn(async (_b, id, _patch, _m) => ({ id })),
    updateStatus: jest.fn(async (_b, id, status) => ({
      id,
      caseCode: 'GR-PDV2612-0007',
      status,
    })),
  };
  const service = new CaseIntakeService(ds as never, cases as never);
  return { service, cases, m, qb };
}

const where = (qb: Record<string, jest.Mock>) =>
  qb.andWhere.mock.calls.map((c) => String(c[0])).join(' | ');

describe('CaseIntakeService.createOrPromote', () => {
  it('không có phiếu Tiếp nhận cùng biển: tạo mới ở Báo giá', async () => {
    const { service, cases, m } = make(null);
    const out = await service.createOrPromote(
      'b1',
      { licensePlate: '51G-123.45', branchId: 'b2' },
      'u1',
    );
    expect(out.promoted).toBe(false);
    // Chi nhánh ghi lên phiếu là chi nhánh trên form, không phải chi nhánh đang lọc ('b1').
    expect(cases.create).toHaveBeenCalledWith(
      'b2',
      { licensePlate: '51G-123.45', branchId: 'b2' },
      'u1',
      m,
    );
    expect(cases.update).not.toHaveBeenCalled();
    // Khóa cùng khóa với "Thêm xe mới" của bảng xưởng.
    expect(m.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      ['workshop:51G12345'],
    );
  });

  it('có phiếu Tiếp nhận cùng biển: ghi form lên phiếu đó (giữ mã, gộp extraData) rồi chuyển Báo giá', async () => {
    const { service, cases, m } = make(intakeCase());
    const out = await service.createOrPromote(
      'b1',
      {
        licensePlate: '51g 12345',
        caseCode: 'GR-PDV2612-0999',
        requestDescription: 'Thay dầu',
        services: [{ productName: 'Dầu', quantity: 1, unitPrice: 1 }],
        extraData: { note: 'x' },
      },
      'u1',
    );
    expect(out).toMatchObject({
      promoted: true,
      case: { id: 'k-intake', status: CaseStatus.QUOTED },
    });
    expect(cases.create).not.toHaveBeenCalled();
    const [branch, id, patch, manager] = cases.update.mock.calls[0];
    expect([branch, id, manager]).toEqual(['b1', 'k-intake', m]);
    expect(patch).not.toHaveProperty('caseCode');
    expect(patch).toMatchObject({
      requestDescription: 'Thay dầu',
      services: [{ productName: 'Dầu' }],
      extraData: { reception: { id: 'r1' }, keep: 1, note: 'x' },
    });
    expect(cases.updateStatus).toHaveBeenCalledWith(
      'b1',
      'k-intake',
      CaseStatus.QUOTED,
      'u1',
      m,
    );
  });

  it('chỉ tìm phiếu NATIVE, đang Tiếp nhận, có trên bảng xưởng, cùng biển chuẩn hóa, trong chi nhánh', async () => {
    const { service, qb } = make(null);
    await service.createOrPromote('b1', { licensePlate: '51G-123.45' }, 'u1');
    const sql = where(qb);
    expect(sql).toContain('c.origin = :origin');
    expect(sql).toContain('c.status = :status');
    expect(sql).toContain('workshop_tracked_at IS NOT NULL');
    expect(sql).toContain('c.branch_id = :scopeBranchId');
  });

  it('biển số trống: tạo mới, không dò', async () => {
    const { service, cases, m } = make(intakeCase());
    await service.createOrPromote('b1', { licensePlate: ' - ' }, 'u1');
    expect(m.query).not.toHaveBeenCalled();
    expect(cases.create).toHaveBeenCalled();
  });
});

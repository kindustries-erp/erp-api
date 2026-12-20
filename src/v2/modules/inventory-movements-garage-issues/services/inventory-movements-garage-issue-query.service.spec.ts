import { InventoryMovementsGarageIssueQueryService } from './inventory-movements-garage-issue-query.service';

const CASE_A = '11111111-1111-4111-8111-111111111111';
const CASE_B = '22222222-2222-4222-8222-222222222222';

const build = (rows: unknown[] = []) => {
  const repo = { findAndCount: jest.fn(async () => [[], 0]) };
  const ds: any = {
    getRepository: jest.fn(() => repo),
    query: jest.fn(async () => rows),
  };
  const svc = new InventoryMovementsGarageIssueQueryService(ds, {} as any);
  return { svc, repo, ds };
};

describe('InventoryMovementsGarageIssueQueryService', () => {
  it('lọc danh sách theo sourceId khi client gửi', async () => {
    const { svc, repo } = build();
    await svc.findAll({ sourceId: CASE_A } as never);
    const arg = (repo.findAndCount.mock.calls as any[][])[0][0];
    expect(arg.where.sourceId).toBe(CASE_A);
    expect(arg.where.isDeleted).toBe(false);
  });

  it('không gửi sourceId thì không lọc theo nguồn', async () => {
    const { svc, repo } = build();
    await svc.findAll({});
    const arg = (repo.findAndCount.mock.calls as any[][])[0][0];
    expect(arg.where).not.toHaveProperty('sourceId');
  });

  it('sourceCodes tra mã phiếu dịch vụ một lần cho cả trang, bỏ id trùng', async () => {
    const { svc, ds } = build([
      { id: CASE_A, case_code: 'GR-PDV-001' },
      { id: CASE_B, case_code: 'GR-PDV-002' },
    ]);
    const codes = await svc.sourceCodes([
      { sourceType: 'GARAGE_CASE', sourceId: CASE_A },
      { sourceType: 'GARAGE_CASE', sourceId: CASE_A },
      { sourceType: 'GARAGE_CASE', sourceId: CASE_B },
      { sourceType: null, sourceId: null },
    ]);
    expect(ds.query).toHaveBeenCalledTimes(1);
    expect(ds.query.mock.calls[0][1]).toEqual([[CASE_A, CASE_B]]);
    expect(codes.get(CASE_A)).toBe('GR-PDV-001');
    expect(codes.get(CASE_B)).toBe('GR-PDV-002');
  });

  it('sourceCodes không truy vấn khi không phiếu nào có nguồn phiếu dịch vụ', async () => {
    const { svc, ds } = build();
    const codes = await svc.sourceCodes([
      { sourceType: null, sourceId: null },
      { sourceType: 'OTHER', sourceId: CASE_A },
    ]);
    expect(ds.query).not.toHaveBeenCalled();
    expect(codes.size).toBe(0);
  });
});

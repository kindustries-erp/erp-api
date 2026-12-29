import { GarageCaseIssueWarehouseService } from './garage-case-issue-warehouse.service';

function build(
  issue: object | null,
  caseStatus = 'IN_PROGRESS',
  synced: object = { action: 'REPLACE', issue: { id: 'i2', status: 'POSTED' } },
) {
  const manager = {
    findOne: jest.fn(async () => issue),
    findOneOrFail: jest.fn(async () => issue),
    query: jest.fn(async (sql: string) =>
      sql.includes('"cases_garage"')
        ? [{ status: caseStatus }]
        : [
            { id: 'main', purpose: 'MAIN', isDefault: true },
            { id: 'transit', purpose: 'TRANSIT', isDefault: false },
          ],
    ),
  };
  const caseIssues = {
    syncCase: jest.fn(async () => synced),
    publishChanged: jest.fn(),
  };
  const service = new GarageCaseIssueWarehouseService(
    { transaction: (work: (m: unknown) => unknown) => work(manager) } as never,
    caseIssues as never,
  );
  return { service, caseIssues, manager };
}

const issue = (over = {}) => ({
  id: 'i1',
  sourceType: 'GARAGE_CASE',
  sourceId: 'c1',
  branchId: 'b1',
  status: 'POSTED',
  ...over,
});

describe('GarageCaseIssueWarehouseService', () => {
  it('lập lại phiếu xuất ở kho vừa chọn rồi báo hạch toán', async () => {
    const { service, caseIssues, manager } = build(issue());
    expect(await service.change('i1', 'main', 'u1')).toBe('i2');
    expect(caseIssues.syncCase).toHaveBeenCalledWith(manager, 'c1', 'u1', {
      warehouseId: 'main',
    });
    expect(caseIssues.publishChanged).toHaveBeenCalledWith('c1', 'u1');
  });

  it.each([
    [
      'kho mới không đủ hàng',
      { action: 'REPLACE', issue: { id: 'i2', status: 'DRAFT' } },
      'không đủ hàng',
    ],
    ['tính năng tắt', { action: 'NONE', issue: null }, 'không tự xuất kho'],
  ])('phiếu đã ghi sổ giữ nguyên khi %s', async (_name, synced, message) => {
    const { service, caseIssues } = build(issue(), 'IN_PROGRESS', synced);
    await expect(service.change('i1', 'main', 'u1')).rejects.toThrow(message);
    expect(caseIssues.publishChanged).not.toHaveBeenCalled();
  });

  it.each([
    ['phiếu lập tay', issue({ sourceType: null }), 'IN_PROGRESS', 'main'],
    ['phiếu đã bị thay', issue({ status: 'CANCELLED' }), 'IN_PROGRESS', 'main'],
    ['phiếu dịch vụ đã hoàn thành', issue(), 'COMPLETED', 'main'],
    ['kho không thuộc chi nhánh', issue(), 'IN_PROGRESS', 'other'],
  ])('từ chối: %s', async (_name, row, caseStatus, warehouseId) => {
    const { service, caseIssues } = build(row, caseStatus);
    await expect(service.change('i1', warehouseId, 'u1')).rejects.toThrow();
    expect(caseIssues.syncCase).not.toHaveBeenCalled();
    expect(caseIssues.publishChanged).not.toHaveBeenCalled();
  });
});

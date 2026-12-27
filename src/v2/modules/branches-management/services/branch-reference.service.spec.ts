import { BranchReferenceService } from './branch-reference.service';

describe('BranchReferenceService', () => {
  const dataSource = { query: jest.fn() };
  let service: BranchReferenceService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new BranchReferenceService(dataSource as never);
  });

  it('trả rỗng khi không bảng nào tham chiếu', async () => {
    dataSource.query.mockResolvedValue([{ count: '0' }]);
    expect(await service.findReferences('b1')).toEqual([]);
    expect(dataSource.query).toHaveBeenCalledTimes(15);
  });

  it('chỉ trả các bảng còn tham chiếu kèm số dòng, id đi qua tham số', async () => {
    dataSource.query.mockImplementation((sql: string) =>
      Promise.resolve([
        {
          count: sql.includes('cashflow_vouchers_management')
            ? '2184'
            : sql.includes('debts_garage')
              ? '2'
              : '0',
        },
      ]),
    );
    const refs = await service.findReferences('b1');
    expect(refs).toEqual(
      expect.arrayContaining([
        { table: 'cashflow_vouchers_management', count: 2184 },
        { table: 'debts_garage', count: 2 },
      ]),
    );
    for (const call of dataSource.query.mock.calls)
      expect(call[1]).toEqual(['b1']);
  });

  it('nhân viên đã xóa mềm không chặn xóa chi nhánh', async () => {
    dataSource.query.mockResolvedValue([{ count: '0' }]);
    await service.findReferences('b1');
    const sql = dataSource.query.mock.calls
      .map((c: unknown[]) => c[0] as string)
      .find((q: string) => q.includes('employees_management'));
    expect(sql).toContain('is_deleted = false');
  });

  it('nhân viên khớp theo mảng branch_ids (làm nhiều chi nhánh), bảng khác theo branch_id', async () => {
    dataSource.query.mockResolvedValue([{ count: '0' }]);
    await service.findReferences('b1');
    const sqls = dataSource.query.mock.calls.map(
      (c: unknown[]) => c[0] as string,
    );
    const employees = sqls.find((q: string) =>
      q.includes('employees_management'),
    );
    expect(employees).toContain('$1 = ANY(branch_ids)');
    expect(employees).not.toContain('branch_id = $1');
    expect(sqls.find((q: string) => q.includes('debts_garage'))).toContain(
      'branch_id = $1',
    );
  });

  it('phiếu thu chi garage và dòng tiền v2 khớp cả branch_id lẫn branch_ids, bỏ dòng xóa mềm', async () => {
    dataSource.query.mockResolvedValue([{ count: '0' }]);
    await service.findReferences('b1');
    const sqls = dataSource.query.mock.calls.map(
      (c: unknown[]) => c[0] as string,
    );
    for (const table of [
      'cashflow_vouchers_garage',
      'cashflow_vouchers_management',
    ]) {
      const sql = sqls.find((q: string) => q.includes(`${table}`));
      expect(sql).toContain('(branch_id = $1 OR $1 = ANY(branch_ids))');
      expect(sql).toContain('is_deleted = false');
    }
  });

  it('khóa đổi mã số khi chi nhánh đã có tài khoản con', async () => {
    dataSource.query.mockResolvedValueOnce([{ count: '6' }]);
    expect(await service.isBranchNoLocked('b1')).toBe(true);
    expect(dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('chart_of_accounts_management'),
      ['b1'],
    );
    dataSource.query.mockResolvedValueOnce([{ count: '0' }]);
    expect(await service.isBranchNoLocked('b1')).toBe(false);
  });
});

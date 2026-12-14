import { CashflowMasterLookupService } from './cashflow-master-lookup.service';

describe('CashflowMasterLookupService', () => {
  it('bỏ danh mục chưa gắn tài khoản; không truy vấn khi không có id', async () => {
    const dataSource = {
      query: jest.fn().mockResolvedValue([
        { id: 'b1', accountId: 'acc' },
        { id: 'c1', accountId: null },
      ]),
    };
    const service = new CashflowMasterLookupService(dataSource as never);
    await expect(service.accountingAccountsOf([])).resolves.toEqual(new Map());
    expect(dataSource.query).not.toHaveBeenCalled();
    await expect(service.accountingAccountsOf(['b1', 'c1'])).resolves.toEqual(
      new Map([['b1', 'acc']]),
    );
  });

  it('chỉ liệt kê danh mục chưa xóa, lấy chi nhánh v2', async () => {
    const manager = { query: jest.fn().mockResolvedValue([]) };
    const service = new CashflowMasterLookupService({} as never);
    await service.listUsingAccount('acc', manager as never);
    const [sql, params] = manager.query.mock.calls[0] as [string, string[]];
    expect(sql).toContain('a.is_deleted = false');
    expect(sql).toContain('branches_management');
    expect(params).toEqual(['acc']);
  });
});

import { LegacyChartOfAccountMirrorService } from './legacy-chart-of-account-mirror.service';

describe('LegacyChartOfAccountMirrorService', () => {
  it('upsert sang bảng V1 theo cùng id, kể cả cờ xóa mềm', async () => {
    const manager = { query: jest.fn().mockResolvedValue([]) };
    await new LegacyChartOfAccountMirrorService().mirror(
      manager as never,
      {
        id: 'a',
        accountCode: '341',
        accountName: 'Vay',
        accountType: 'LIABILITY',
        parentId: null,
        isActive: true,
        isDeleted: true,
      } as never,
    );
    const [sql, params] = manager.query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INSERT INTO erp_chart_of_accounts');
    expect(sql).toContain('ON CONFLICT (id) DO UPDATE');
    expect(params).toEqual(['a', '341', 'Vay', 'LIABILITY', null, true, true]);
  });
});

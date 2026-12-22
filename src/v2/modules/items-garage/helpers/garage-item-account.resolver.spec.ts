import { resolveGarageItemAccounts } from './garage-item-account.resolver';

describe('resolveGarageItemAccounts', () => {
  const group = {
    inventoryAccountId: 'g-1561',
    revenueAccountId: 'g-5111',
    cogsAccountId: 'g-632',
    isActive: true,
  };

  it('mã hàng không ghi đè thì lấy trọn tài khoản của nhóm', () => {
    expect(resolveGarageItemAccounts({}, group)).toEqual({
      inventoryAccountId: 'g-1561',
      revenueAccountId: 'g-5111',
      cogsAccountId: 'g-632',
      sources: {
        inventoryAccountId: 'GROUP',
        revenueAccountId: 'GROUP',
        cogsAccountId: 'GROUP',
      },
    });
  });

  it('ghi đè trên mã hàng được ưu tiên, phần còn lại theo nhóm', () => {
    expect(
      resolveGarageItemAccounts(
        { revenueAccountId: 'i-5113', cogsAccountId: null },
        group,
      ),
    ).toEqual({
      inventoryAccountId: 'g-1561',
      revenueAccountId: 'i-5113',
      cogsAccountId: 'g-632',
      sources: {
        inventoryAccountId: 'GROUP',
        revenueAccountId: 'ITEM',
        cogsAccountId: 'GROUP',
      },
    });
  });

  it('không có nhóm hoặc nhóm thiếu tài khoản thì trả null', () => {
    expect(resolveGarageItemAccounts({ inventoryAccountId: 'i-1562' })).toEqual(
      {
        inventoryAccountId: 'i-1562',
        revenueAccountId: null,
        cogsAccountId: null,
        sources: {
          inventoryAccountId: 'ITEM',
          revenueAccountId: null,
          cogsAccountId: null,
        },
      },
    );
    expect(
      resolveGarageItemAccounts({}, { inventoryAccountId: null }).sources
        .inventoryAccountId,
    ).toBeNull();
  });

  it('nhóm đã ngừng dùng không cấp tài khoản, ghi đè vẫn giữ', () => {
    const result = resolveGarageItemAccounts(
      { cogsAccountId: 'i-632' },
      { ...group, isActive: false },
    );
    expect(result.inventoryAccountId).toBeNull();
    expect(result.cogsAccountId).toBe('i-632');
  });
});

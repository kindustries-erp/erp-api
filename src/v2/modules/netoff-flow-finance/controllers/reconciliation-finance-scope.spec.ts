import { RBAC_BRANCH_SCOPED_KEY } from '@/auth/decorators/branch-scoped.decorator';

import { ReconciliationFinanceWebController } from './reconciliation-finance-web.controller';
import { ReconciliationFinanceController } from './reconciliation-finance.controller';

/** Đối soát chỉ dành cho kế toán tổng: gắn `@BranchScoped` là mở cho tài khoản chi nhánh. */
describe('phạm vi chi nhánh của đối soát', () => {
  it.each([
    ReconciliationFinanceController,
    ReconciliationFinanceWebController,
  ])('%p không gắn BranchScoped ở lớp và ở route nào', (controller) => {
    const handlers = Object.values(
      Object.getOwnPropertyDescriptors(controller.prototype),
    ).map((d) => d.value as object);
    for (const target of [controller, ...handlers]) {
      expect(
        Reflect.getMetadata(RBAC_BRANCH_SCOPED_KEY, target),
      ).toBeUndefined();
    }
  });

  it('không chuyển chi nhánh đang chọn xuống facade', async () => {
    const facade = { list: jest.fn() };
    await new ReconciliationFinanceWebController(facade as never).list({
      user: { sub: 'u1' },
    });
    expect(facade.list).toHaveBeenCalledWith({
      userId: 'u1',
      branchId: undefined,
    });
  });
});

import { RBAC_PERMISSIONS_KEY } from '@/auth/decorators/require-permissions.decorator';
import { ErpAction, ErpResource } from '@/v2/core/platform/rbac';
import { RBAC_BRANCH_SCOPED_KEY } from '@/auth/decorators/branch-scoped.decorator';
import { ProcurementOrderController } from './controllers/procurement-order.controller';
import { ProcurementOrderReceiptsController } from './controllers/procurement-order-receipts.controller';

const perm = (fn: (...args: never[]) => unknown) =>
  Reflect.getMetadata(RBAC_PERMISSIONS_KEY, fn) as Array<{
    resource: string;
    action: string;
  }>;

describe('ProcurementOrderController RBAC', () => {
  const c = ProcurementOrderController.prototype;
  const receipts = ProcurementOrderReceiptsController.prototype;

  it('duyệt và từ chối dùng quyền riêng, không gộp vào UPDATE', () => {
    expect(perm(c.approve as never)).toEqual([
      { resource: ErpResource.PROCUREMENT_ORDERS, action: ErpAction.APPROVE },
    ]);
    expect(perm(c.reject as never)).toEqual([
      { resource: ErpResource.PROCUREMENT_ORDERS, action: ErpAction.REJECT },
    ]);
  });

  it('nhận hàng và nghiệm thu đều cần UPDATE trên đúng resource PO', () => {
    expect(perm(receipts.receive as never)[0]).toMatchObject({
      resource: ErpResource.PROCUREMENT_ORDERS,
      action: ErpAction.UPDATE,
    });
    expect(perm(receipts.accept as never)[0]).toMatchObject({
      resource: ErpResource.PROCUREMENT_ORDERS,
      action: ErpAction.UPDATE,
    });
    expect(perm(receipts.voidAcceptance as never)[0].action).toBe(
      ErpAction.UPDATE,
    );
  });

  it('hai controller đều kiểm chi nhánh của đơn theo bản ghi', () => {
    for (const target of [
      ProcurementOrderController,
      ProcurementOrderReceiptsController,
    ]) {
      expect(Reflect.getMetadata(RBAC_BRANCH_SCOPED_KEY, target)).toMatchObject(
        { record: { table: 'proc_orders_erp' } },
      );
    }
  });
});

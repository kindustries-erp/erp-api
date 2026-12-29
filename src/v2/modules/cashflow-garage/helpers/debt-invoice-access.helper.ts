import { ForbiddenException } from '@nestjs/common';
import {
  checkPermissionMatch,
  ErpAction,
  ErpResource,
  resolveRouteBranchScope,
  type RbacAccessService,
} from '@/v2/core/platform/rbac';

const INVOICES_READ = {
  resource: ErpResource.INVOICES,
  action: ErpAction.READ,
};

/** Cột chỉ người có `INVOICES:READ` mới xem, lọc và sắp xếp được. */
const INVOICE_COLUMN =
  /\b(?:invoiceRequired|invoicedAmount|invoiceMissing|invoiceStatus)\b/;
const QUERY_KEYS = [
  'sort',
  'column',
  'filters',
  'column_filters',
  'column_search',
  'column_operators',
  'date_ranges',
] as const;

/**
 * Người gọi có được xem số hóa đơn không. Quyền hóa đơn giới hạn chi nhánh thì chỉ xem được khi đang lọc
 * đúng một chi nhánh trong phạm vi đó.
 */
export async function canReadDebtInvoices(
  rbac: RbacAccessService,
  userId: string | undefined,
  branchId: string | undefined,
): Promise<boolean> {
  if (!userId) return false;
  const grants = await rbac.getUserPermissions(userId);
  if (
    !checkPermissionMatch(grants, INVOICES_READ.resource, INVOICES_READ.action)
  ) {
    return false;
  }
  const scope = resolveRouteBranchScope(grants, [INVOICES_READ]);
  return (
    !scope.restricted || (!!branchId && scope.branchIds.includes(branchId))
  );
}

/** Không được xem hóa đơn mà lọc hoặc sắp theo cột hóa đơn thì từ chối, tránh dò số qua kết quả lọc. */
export function assertInvoiceColumnsAllowed(
  query: object,
  visible: boolean,
): void {
  if (visible) return;
  const values = query as Record<string, unknown>;
  const asked = QUERY_KEYS.some((key) => {
    const value = values[key];
    if (value === undefined || value === null) return false;
    return INVOICE_COLUMN.test(
      typeof value === 'string' ? value : JSON.stringify(value),
    );
  });
  if (asked) {
    throw new ForbiddenException('Bạn không có quyền xem hóa đơn');
  }
}

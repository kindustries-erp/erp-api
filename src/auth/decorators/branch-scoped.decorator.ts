import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from '@nestjs/common';

export const RBAC_BRANCH_SCOPED_KEY = 'rbac_branch_scoped';

/** Khóa gắn trên request sau khi guard áp phạm vi chi nhánh của quyền. */
export const RBAC_BRANCH_SCOPE_REQUEST_KEY = 'rbacBranchScope';

export interface BranchScopedOptions {
  /**
   * Bảng chứa bản ghi của route có `:id`. Guard đọc `branch_id` / `branch_ids` của bản ghi
   * và từ chối khi bản ghi không thuộc chi nhánh được phép.
   */
  record?: {
    table: string;
    idParam?: string;
    /** Tên trường mảng id trong body (route sửa hàng loạt): mọi bản ghi phải thuộc chi nhánh được phép. */
    bodyIdsKey?: string;
  };
  /** Tên tham số query mà route dùng để lọc chi nhánh (ví dụ `branchId`, `branch_id`). */
  queryParam?: string;
}

/**
 * Đánh dấu route (hoặc cả controller) đã được rà là lọc đúng theo chi nhánh.
 * Tài khoản có quyền giới hạn chi nhánh chỉ gọi được route có decorator này;
 * route không đánh dấu thì bị từ chối (an toàn mặc định).
 */
export const BranchScoped = (options: BranchScopedOptions = {}) =>
  SetMetadata(RBAC_BRANCH_SCOPED_KEY, options);

export interface RequestBranchScope {
  restricted: boolean;
  branchIds: string[];
}

/** Header web gửi khi trang đang khóa một chi nhánh (trang trong nhóm đơn vị): lọc chặt như quyền giới hạn. */
export const BRANCH_STRICT_HEADER = 'x-erp-branch-strict';

/**
 * `true` khi phải lọc chặt theo chi nhánh (không kèm bản ghi chưa gán chi nhánh):
 * quyền của người gọi bị giới hạn chi nhánh, hoặc web gửi `x-erp-branch-strict: 1`.
 */
export const BranchScopeRestricted = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): boolean => {
    const request = ctx.switchToHttp().getRequest<{
      headers?: Record<string, unknown>;
      [key: string]: unknown;
    }>();
    const scope = request[RBAC_BRANCH_SCOPE_REQUEST_KEY] as
      | RequestBranchScope
      | undefined;
    return (
      !!scope?.restricted || request.headers?.[BRANCH_STRICT_HEADER] === '1'
    );
  },
);

/**
 * Chi nhánh phải lọc chặt, hoặc `undefined` khi người gọi xem toàn công ty.
 * Dùng cho route kiểm bản ghi cha (tài khoản NH, sổ quỹ) thay vì lọc danh sách.
 */
export const StrictBranchId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string | undefined => {
    const request = ctx.switchToHttp().getRequest<{
      headers?: Record<string, unknown>;
      [key: string]: unknown;
    }>();
    const scope = request[RBAC_BRANCH_SCOPE_REQUEST_KEY] as
      | RequestBranchScope
      | undefined;
    const strict =
      !!scope?.restricted || request.headers?.[BRANCH_STRICT_HEADER] === '1';
    const header = request.headers?.['x-erp-branch-id'];
    return strict && typeof header === 'string' && header.trim()
      ? header.trim()
      : undefined;
  },
);

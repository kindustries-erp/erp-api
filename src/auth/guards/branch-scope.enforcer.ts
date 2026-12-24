import { ForbiddenException } from '@nestjs/common';
import { BRANCH_HEADER, parseBranchHeader } from '@/v2/core/platform/branches';
import type { RbacBranchScope } from '@/v2/core/platform/rbac';
import {
  BranchScopedOptions,
  RBAC_BRANCH_SCOPE_REQUEST_KEY,
} from '../decorators/branch-scoped.decorator';

export interface BranchScopeRequest {
  headers: Record<string, unknown>;
  query?: Record<string, unknown>;
  params?: Record<string, unknown>;
  body?: unknown;
  [key: string]: unknown;
}

export interface RecordBranches {
  branchId?: string | null;
  branchIds?: string[] | null;
}

/** Đọc chi nhánh của một bản ghi; `null` khi không có bản ghi (để service trả 404). */
export type RecordBranchLookup = (
  table: string,
  id: string,
) => Promise<RecordBranches | null>;

const DENIED =
  'Tài khoản của bạn chỉ được thao tác trong chi nhánh được phân quyền';

const asString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/**
 * Áp phạm vi chi nhánh của quyền lên request. Chỉ chạy khi quyền bị giới hạn:
 * - route chưa đánh dấu `@BranchScoped` thì từ chối;
 * - header / query / body trỏ chi nhánh ngoài phạm vi thì từ chối;
 * - không gửi chi nhánh thì ép về chi nhánh được phép đầu tiên;
 * - route có `:id` thì bản ghi phải thuộc chi nhánh được phép.
 */
export async function enforceBranchScope(
  request: BranchScopeRequest,
  scope: RbacBranchScope,
  options: BranchScopedOptions | undefined,
  lookup: RecordBranchLookup,
): Promise<void> {
  if (!scope.restricted) return;
  if (!options || !scope.branchIds.length) {
    throw new ForbiddenException(DENIED);
  }
  const allowed = new Set(scope.branchIds);
  const deny = (): never => {
    throw new ForbiddenException(DENIED);
  };

  const header = parseBranchHeader(request.headers[BRANCH_HEADER]);
  if (header && !allowed.has(header)) deny();
  let effective = header ?? scope.branchIds[0];

  if (options.queryParam) {
    const fromQuery = asString(request.query?.[options.queryParam]);
    if (fromQuery && !allowed.has(fromQuery)) deny();
    if (fromQuery && !header) effective = fromQuery;
    // Express 5: `req.query` là getter, phải định nghĩa lại mới giữ được giá trị ép.
    Object.defineProperty(request, 'query', {
      value: { ...(request.query ?? {}), [options.queryParam]: effective },
      writable: true,
      configurable: true,
      enumerable: true,
    });
  }
  request.headers[BRANCH_HEADER] = effective;

  if (request.body && typeof request.body === 'object') {
    const body = request.body as Record<string, unknown>;
    const single = asString(body.branchId) || asString(body.branch_id);
    if (single && !allowed.has(single)) deny();
    for (const key of ['branchIds', 'branch_ids']) {
      const list = body[key];
      if (Array.isArray(list) && list.some((id) => !allowed.has(String(id)))) {
        deny();
      }
    }
    // Dòng con (ví dụ `lines[]` của bút toán) cũng không được trỏ chi nhánh ngoài phạm vi.
    for (const value of Object.values(body)) {
      if (!Array.isArray(value)) continue;
      for (const item of value) {
        if (!item || typeof item !== 'object') continue;
        const line = asString((item as Record<string, unknown>).branchId);
        if (line && !allowed.has(line)) deny();
      }
    }
  }

  if (options.record) {
    const { table, idParam = 'id', bodyIdsKey } = options.record;
    const ids = [asString(request.params?.[idParam])];
    const body = request.body as Record<string, unknown> | undefined;
    const bulk = bodyIdsKey ? body?.[bodyIdsKey] : undefined;
    if (Array.isArray(bulk)) ids.push(...bulk.map((id) => asString(id)));
    for (const id of new Set(ids.filter(Boolean))) {
      const row = await lookup(table, id);
      if (!row) continue;
      const owned = [row.branchId, ...(row.branchIds ?? [])].filter(
        (v): v is string => !!v,
      );
      if (!owned.some((branchId) => allowed.has(branchId))) deny();
    }
  }

  request[RBAC_BRANCH_SCOPE_REQUEST_KEY] = {
    restricted: true,
    branchIds: scope.branchIds,
  };
}

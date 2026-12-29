import { ErpAction, ErpResource } from '../enums';
import type {
  RbacPermissionGrant,
  RbacPermissionRequirement,
} from '../contracts/rbac-access.contract';

/** Khóa trong `conditions` của một quyền: danh sách `branches_management.id` được phép. */
export const RBAC_BRANCH_CONDITION_KEY = 'branchIds';

/**
 * Phạm vi chi nhánh của người dùng cho một yêu cầu quyền.
 * `restricted = false`: toàn công ty. `restricted = true`: chỉ các `branchIds`.
 */
export interface RbacBranchScope {
  restricted: boolean;
  branchIds: string[];
}

export const UNRESTRICTED_BRANCH_SCOPE: RbacBranchScope = {
  restricted: false,
  branchIds: [],
};

/** Chi nhánh ghi trong `conditions`; mảng rỗng nghĩa là quyền không giới hạn chi nhánh. */
export function grantBranchIds(
  conditions?: Record<string, unknown> | null,
): string[] {
  const raw = conditions?.[RBAC_BRANCH_CONDITION_KEY];
  if (!Array.isArray(raw)) return [];
  return [
    ...new Set(raw.filter((v): v is string => typeof v === 'string' && !!v)),
  ];
}

function grantMatches(
  grant: Pick<RbacPermissionGrant, 'resource' | 'action'>,
  resource: string,
  action: string,
): boolean {
  const resources = [resource, String(ErpResource.SUPER_ADMIN), '*'];
  const actions = [action, String(ErpAction.ALL), '*'];
  return (
    resources.includes(String(grant.resource)) &&
    actions.includes(String(grant.action))
  );
}

/**
 * Phạm vi chi nhánh cho một cặp (resource, action): gộp mọi quyền khớp.
 * Có một quyền khớp không giới hạn thì toàn công ty; ngược lại là hợp các chi nhánh.
 * Không có quyền nào khớp cũng trả "không giới hạn": việc từ chối là của bước kiểm quyền.
 */
export function resolveBranchScope(
  grants: RbacPermissionGrant[],
  resource: string,
  action: string,
): RbacBranchScope {
  const matched = grants.filter((g) => grantMatches(g, resource, action));
  if (!matched.length) return UNRESTRICTED_BRANCH_SCOPE;
  const ids = new Set<string>();
  for (const grant of matched) {
    const branchIds = grantBranchIds(grant.conditions);
    if (!branchIds.length) return UNRESTRICTED_BRANCH_SCOPE;
    branchIds.forEach((id) => ids.add(id));
  }
  return { restricted: true, branchIds: [...ids] };
}

/** Giao hai phạm vi (dùng cho yêu cầu AND nhiều quyền). */
export function intersectBranchScopes(
  a: RbacBranchScope,
  b: RbacBranchScope,
): RbacBranchScope {
  if (!a.restricted) return b;
  if (!b.restricted) return a;
  return {
    restricted: true,
    branchIds: a.branchIds.filter((id) => b.branchIds.includes(id)),
  };
}

/** Hợp hai phạm vi (dùng cho yêu cầu OR nhiều quyền). */
export function unionBranchScopes(
  a: RbacBranchScope,
  b: RbacBranchScope,
): RbacBranchScope {
  if (!a.restricted || !b.restricted) return UNRESTRICTED_BRANCH_SCOPE;
  return {
    restricted: true,
    branchIds: [...new Set([...a.branchIds, ...b.branchIds])],
  };
}

/**
 * Phạm vi chi nhánh của một route: mọi quyền AND giao nhau, nhóm quyền OR
 * lấy hợp của những quyền người dùng thật sự có.
 */
export function resolveRouteBranchScope(
  grants: RbacPermissionGrant[],
  all: RbacPermissionRequirement[] = [],
  any: RbacPermissionRequirement[] = [],
): RbacBranchScope {
  let scope = UNRESTRICTED_BRANCH_SCOPE;
  for (const req of all) {
    scope = intersectBranchScopes(
      scope,
      resolveBranchScope(grants, req.resource, req.action),
    );
  }
  const held = any.filter((req) =>
    grants.some((g) => grantMatches(g, req.resource, req.action)),
  );
  if (held.length) {
    const anyScope = held
      .map((req) => resolveBranchScope(grants, req.resource, req.action))
      .reduce(unionBranchScopes);
    scope = intersectBranchScopes(scope, anyScope);
  }
  return scope;
}

/**
 * Gộp quyền trùng (resource, action) từ nhiều vai trò mà không làm mất phạm vi:
 * một bản không giới hạn thắng, ngược lại hợp các chi nhánh.
 */
export function mergePermissionGrants<T extends RbacPermissionGrant>(
  grants: T[],
): T[] {
  const byKey = new Map<string, T>();
  for (const grant of grants) {
    const key = `${grant.resource}:${grant.action}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, grant);
      continue;
    }
    const prevIds = grantBranchIds(prev.conditions);
    const nextIds = grantBranchIds(grant.conditions);
    if (!prevIds.length) continue;
    if (!nextIds.length) {
      byKey.set(key, grant);
      continue;
    }
    byKey.set(key, {
      ...prev,
      conditions: {
        ...(prev.conditions ?? {}),
        [RBAC_BRANCH_CONDITION_KEY]: [...new Set([...prevIds, ...nextIds])],
      },
    });
  }
  return [...byKey.values()];
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Chuẩn hóa `conditions` trước khi lưu. `branchIds` phải là mảng UUID; sai kiểu thì ném lỗi
 * (không lưu, vì quyền có `branchIds` hỏng sẽ bị hiểu là không giới hạn). Mảng rỗng thì bỏ khóa.
 */
export function normalizeGrantConditions(
  conditions: unknown,
): Record<string, unknown> | null {
  if (conditions === null || conditions === undefined) return null;
  if (typeof conditions !== 'object' || Array.isArray(conditions)) {
    throw new TypeError('conditions phải là object');
  }
  const { [RBAC_BRANCH_CONDITION_KEY]: raw, ...rest } = conditions as Record<
    string,
    unknown
  >;
  const next: Record<string, unknown> = { ...rest };
  if (raw !== null && raw !== undefined) {
    if (
      !Array.isArray(raw) ||
      raw.some((v) => typeof v !== 'string' || !UUID_RE.test(v))
    ) {
      throw new TypeError('conditions.branchIds phải là mảng UUID chi nhánh');
    }
    const ids = [...new Set(raw as string[])];
    if (ids.length) next[RBAC_BRANCH_CONDITION_KEY] = ids;
  }
  return Object.keys(next).length ? next : null;
}

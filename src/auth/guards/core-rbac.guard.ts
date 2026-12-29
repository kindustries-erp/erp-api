import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Logger,
  Optional,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import {
  checkPermissionMatch,
  RbacAccessService,
  resolveRouteBranchScope,
} from '@/v2/core/platform/rbac';
import {
  BranchScopedOptions,
  RBAC_BRANCH_SCOPED_KEY,
} from '../decorators/branch-scoped.decorator';
import {
  BranchScopeRequest,
  enforceBranchScope,
  RecordBranches,
} from './branch-scope.enforcer';
import {
  RequiredPermission,
  RBAC_PERMISSIONS_KEY,
  RBAC_ANY_PERMISSIONS_KEY,
} from '../decorators/require-permissions.decorator';

@Injectable()
export class CoreRbacGuard implements CanActivate {
  private readonly logger = new Logger(CoreRbacGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly rbacAccessService: RbacAccessService,
    @Optional()
    @InjectDataSource()
    private readonly dataSource?: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions = this.reflector.getAllAndOverride<
      RequiredPermission[]
    >(RBAC_PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);

    const requiredAnyPermissions = this.reflector.getAllAndOverride<
      RequiredPermission[]
    >(RBAC_ANY_PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);

    const hasAndPerms = requiredPermissions && requiredPermissions.length > 0;
    const hasOrPerms =
      requiredAnyPermissions && requiredAnyPermissions.length > 0;

    if (!hasAndPerms && !hasOrPerms) {
      return true; // Nếu không yêu cầu quyền gì, cho phép qua
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user || !user.sub) {
      this.logger.warn('CoreRbacGuard: User không tồn tại trong request');
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này');
    }

    const userId = user.sub;
    // Nạp quyền một lần cho cả kiểm quyền lẫn phạm vi chi nhánh.
    const grants = await this.rbacAccessService.getUserPermissions(userId);

    // 1. Check tất cả các quyền bắt buộc (AND logic)
    if (hasAndPerms) {
      const hasAll = requiredPermissions.every((req) =>
        checkPermissionMatch(grants, req.resource, req.action),
      );
      if (!hasAll) {
        this.logger.warn(
          `User ${userId} bị từ chối quyền bắt buộc: ${JSON.stringify(requiredPermissions)}`,
        );
        throw new ForbiddenException(
          'Bạn không có quyền thực hiện thao tác này',
        );
      }
    }

    // 2. Check ít nhất 1 trong các quyền (OR logic)
    if (hasOrPerms) {
      const hasAny = requiredAnyPermissions.some((req) =>
        checkPermissionMatch(grants, req.resource, req.action),
      );
      if (!hasAny) {
        this.logger.warn(
          `User ${userId} không có quyền nào trong danh sách: ${JSON.stringify(requiredAnyPermissions)}`,
        );
        throw new ForbiddenException(
          'Bạn không có quyền thực hiện thao tác này',
        );
      }
    }

    // 3. Quyền giới hạn chi nhánh (conditions.branchIds): ép và kiểm chi nhánh của request
    const scope = resolveRouteBranchScope(
      grants,
      hasAndPerms ? requiredPermissions : [],
      hasOrPerms ? requiredAnyPermissions : [],
    );
    if (scope.restricted) {
      const options = this.reflector.getAllAndOverride<
        BranchScopedOptions | undefined
      >(RBAC_BRANCH_SCOPED_KEY, [context.getHandler(), context.getClass()]);
      await enforceBranchScope(
        request as BranchScopeRequest,
        scope,
        options,
        (table, id) => this.findRecordBranches(table, id),
      );
    }

    return true;
  }

  /** Tên bảng lấy từ decorator trong mã nguồn (không phải dữ liệu người dùng). */
  private async findRecordBranches(
    table: string,
    id: string,
  ): Promise<RecordBranches | null> {
    if (!this.dataSource || !/^[a-z_][a-z0-9_]*$/.test(table)) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này');
    }
    const rows: Array<{ branch_id: string | null; branch_ids: unknown }> =
      await this.dataSource.query(
        `SELECT to_jsonb(t)->>'branch_id' AS branch_id, to_jsonb(t)->'branch_ids' AS branch_ids
           FROM "${table}" t WHERE t.id::text = $1 LIMIT 1`,
        [id],
      );
    if (!rows.length) return null;
    const list = rows[0].branch_ids;
    return {
      branchId: rows[0].branch_id,
      branchIds: Array.isArray(list) ? list.map(String) : [],
    };
  }
}

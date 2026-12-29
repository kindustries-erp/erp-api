import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  grantBranchIds,
  normalizeGrantConditions,
} from '@/v2/core/platform/rbac';
import { RbacPermission } from '@/v2/modules/rbac-roles/entities/rbac-permission.entity';
import { UpdateCoreRolePermissionsDto } from '../dto/rbac-core.dto';
import type { PermissionResponse } from '../dto/rbac-response.dto';
import { toPermissionResponse } from '../helpers/rbac-role.mapper';

/** Quyền (resource, action) của một role. Ghi bằng cách thay toàn bộ danh sách. */
@Injectable()
export class RolePermissionsService {
  constructor(
    @InjectRepository(RbacPermission)
    private readonly permissionRepository: Repository<RbacPermission>,
  ) {}

  async getRolePermissions(roleId: string): Promise<PermissionResponse[]> {
    const permissions = await this.permissionRepository.find({
      where: { roleId },
    });
    return permissions.map(toPermissionResponse);
  }

  async updateRolePermissions(
    roleId: string,
    dto: UpdateCoreRolePermissionsDto,
  ): Promise<{ success: boolean }> {
    // Chuẩn hóa và kiểm phạm vi chi nhánh TRƯỚC khi xóa quyền cũ, để dữ liệu sai không làm mất quyền.
    const rows = dto.permissions.map((p) => ({
      resource: p.resource,
      action: p.action,
      conditions: this.normalize(p.conditions),
    }));
    await this.assertBranchesExist(
      rows.flatMap((row) => grantBranchIds(row.conditions)),
    );
    await this.permissionRepository.delete({ roleId });
    const newPerms = rows.map((row) =>
      this.permissionRepository.create({ roleId, ...row }),
    );
    await this.permissionRepository.save(newPerms);
    return { success: true };
  }

  private normalize(conditions: unknown): Record<string, unknown> | null {
    try {
      return normalizeGrantConditions(conditions);
    } catch (error) {
      throw new BadRequestException(
        error instanceof Error ? error.message : 'conditions không hợp lệ',
      );
    }
  }

  private async assertBranchesExist(branchIds: string[]): Promise<void> {
    const ids = [...new Set(branchIds)];
    if (!ids.length) return;
    const found: { id: string }[] = await this.permissionRepository.query(
      'SELECT id FROM branches_management WHERE id = ANY($1::uuid[]) AND is_deleted = false',
      [ids],
    );
    if (found.length !== ids.length) {
      throw new BadRequestException(
        'conditions.branchIds có chi nhánh không tồn tại',
      );
    }
  }
}

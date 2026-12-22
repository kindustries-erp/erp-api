import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AbstractBranchCommandService } from '@/v2/core/platform/branches';
import type { BranchInput } from '@/v2/core/platform/branches';
import { BranchManagement } from '../entities/branch-management.entity';
import {
  findGarageDefaultBranch,
  type GarageBranchFields,
} from '../helpers/garage-branch.helper';
import { BranchReferenceService } from './branch-reference.service';

@Injectable()
export class BranchManagementCommandService extends AbstractBranchCommandService<BranchManagement> {
  constructor(
    @InjectRepository(BranchManagement)
    protected readonly repository: Repository<BranchManagement>,
    protected readonly references: BranchReferenceService,
  ) {
    super();
  }

  override async update(id: string, data: BranchInput) {
    if (data.is_active === false) {
      const current = await this.repository.findOne({
        where: { id, isDeleted: false },
      });
      // Chi nhánh vốn đã ngưng thì vẫn sửa được tên, mã.
      if (current?.isActive) await this.assertNotGarageDefault(id);
    }
    return super.update(id, data);
  }

  override async remove(id: string) {
    await this.assertNotGarageDefault(id);
    return super.remove(id);
  }

  /** Chọn chi nhánh mặc định của garage; cả hệ thống chỉ có một. */
  async setGarageDefault(branchId: string): Promise<GarageBranchFields> {
    return this.repository.manager.transaction(async (m) => {
      // Khóa theo thứ tự id: hai người cùng đổi thì lần lượt, không đụng unique index.
      const branches = await m.find(BranchManagement, {
        where: { isDeleted: false },
        order: { id: 'ASC' },
        lock: { mode: 'pessimistic_write' },
      });
      const target = branches.find((b) => b.id === branchId);
      if (!target) throw new BadRequestException('Chi nhánh không tồn tại.');
      if (!target.isActive) {
        throw new BadRequestException(
          `Chi nhánh ${target.name} đã ngưng hoạt động, không đặt làm mặc định được.`,
        );
      }
      if (!target.isGarageDefault) {
        await m.update(
          BranchManagement,
          { isGarageDefault: true },
          { isGarageDefault: false },
        );
        await m.update(BranchManagement, branchId, { isGarageDefault: true });
      }
      return { branchId: target.id, branchName: target.name };
    });
  }

  /** 409 khi chi nhánh đang được garage dùng làm mặc định. */
  private async assertNotGarageDefault(id: string) {
    const current = await findGarageDefaultBranch(this.repository.manager);
    if (current?.branchId !== id) return;
    throw new ConflictException(
      `${current.branchName} đang là chi nhánh mặc định của garage. Chọn chi nhánh mặc định khác trước.`,
    );
  }
}

import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AbstractBranchCommandService } from '@/v2/core/platform/branches';
import type { BranchInput } from '@/v2/core/platform/branches';
import { BranchManagement } from '../entities/branch-management.entity';
import {
  BRANCH_UNIT_LABELS,
  readBranchUnits,
  unitKeysOfBranch,
} from '../helpers/branch-unit.helper';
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
      if (current?.isActive) await this.assertNotUnitBranch(id);
    }
    return super.update(id, data);
  }

  override async remove(id: string) {
    await this.assertNotUnitBranch(id);
    return super.remove(id);
  }

  /** 409 khi chi nhánh đang gắn với một nhóm đơn vị (Garage, Đào Trí…). */
  private async assertNotUnitBranch(id: string) {
    const units = await readBranchUnits(this.repository.manager);
    const held = unitKeysOfBranch(units, id);
    if (!held.length) return;
    const name = units.find((u) => u.branchId === id)?.branchName;
    throw new ConflictException(
      `${name} đang là chi nhánh của nhóm ${held
        .map((key) => BRANCH_UNIT_LABELS[key])
        .join(', ')}. Chọn chi nhánh khác cho nhóm đó trước.`,
    );
  }
}

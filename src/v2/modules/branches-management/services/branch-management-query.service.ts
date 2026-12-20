import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AbstractBranchQueryService } from '@/v2/core/platform/branches';
import { BranchManagement } from '../entities/branch-management.entity';
import {
  type GarageBranchFields,
  resolveGarageBranch,
} from '../helpers/garage-branch.helper';

@Injectable()
export class BranchManagementQueryService extends AbstractBranchQueryService<BranchManagement> {
  constructor(
    @InjectRepository(BranchManagement)
    protected readonly repository: Repository<BranchManagement>,
  ) {
    super();
  }

  /** Chi nhánh mặc định của chứng từ garage, để form điền sẵn đúng giá trị server sẽ dùng. */
  findGarageDefault(): Promise<GarageBranchFields> {
    return resolveGarageBranch(this.repository.manager);
  }
}

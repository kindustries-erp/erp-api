import { BranchManagement } from '../entities/branch-management.entity';
import { BranchResponseDto } from '../dto/branch-response.dto';

export function toBranchResponse(entity: BranchManagement): BranchResponseDto {
  return {
    id: entity.id,
    extraData: entity.extraData ?? {},
    code: entity.code,
    name: entity.name,
    branchNo: entity.branchNo ?? null,
    address: entity.address,
    isActive: entity.isActive,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsUUID } from 'class-validator';
import {
  BRANCH_UNIT_KEYS,
  type BranchUnitKey,
} from '../helpers/branch-unit.helper';

/** Tham số `:unitKey` của `PUT /api/v2/branches/units/:unitKey`. */
export class BranchUnitParamDto {
  @ApiProperty({ enum: BRANCH_UNIT_KEYS })
  @IsIn(BRANCH_UNIT_KEYS, { message: 'Nhóm đơn vị không hợp lệ.' })
  unitKey: BranchUnitKey;
}

export class AssignBranchUnitDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID(undefined, { message: 'branchId phải là UUID của chi nhánh.' })
  branchId: string;
}

export class BranchUnitResponseDto {
  @ApiProperty({ enum: BRANCH_UNIT_KEYS })
  unitKey: BranchUnitKey;

  @ApiProperty({ nullable: true, type: String })
  branchId: string | null;

  @ApiProperty({ nullable: true, type: String })
  branchName: string | null;
}

import { ApiProperty } from '@nestjs/swagger';
import {
  BRANCH_UNIT_KEYS,
  type BranchUnitKey,
} from '../helpers/branch-unit.helper';

export class BranchResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty({ type: 'object', additionalProperties: true })
  extraData: Record<string, unknown>;

  @ApiProperty()
  code: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ nullable: true, description: 'Mã số 2 chữ số của chi nhánh' })
  branchNo: string | null;

  @ApiProperty({ nullable: true })
  address: string | null;

  @ApiProperty()
  isActive: boolean;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

/** Dòng của danh sách: kèm nhóm đơn vị đang gắn với chi nhánh để web mở `?branch=<nhóm>`. */
export class BranchListItemDto extends BranchResponseDto {
  @ApiProperty({ enum: BRANCH_UNIT_KEYS, isArray: true })
  unitKeys: BranchUnitKey[];
}

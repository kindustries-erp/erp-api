import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

/** Body `PUT /api/v2/branches/garage-default`. */
export class SetGarageDefaultBranchDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID(undefined, { message: 'branchId phải là UUID của chi nhánh.' })
  branchId: string;
}

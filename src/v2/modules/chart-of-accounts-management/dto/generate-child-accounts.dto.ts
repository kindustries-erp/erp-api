import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsUUID,
} from 'class-validator';

/** Body của `POST :id/generate-children`. */
export class GenerateChildAccountsDto {
  @ApiPropertyOptional({
    type: [String],
    description:
      'Chỉ sinh cho các chi nhánh này. Bỏ trống: mọi chi nhánh đang hoạt động.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  branchIds?: string[];
}

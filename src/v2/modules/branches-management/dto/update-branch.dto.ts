import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { ExtraDataField } from '@/v2/core/platform/base/dto/extra-data.decorator';
import { BRANCH_NO_PATTERN } from '@/v2/core/platform/branches/contracts/branch.contract';

// Body của PATCH /api/v2/branches/:id: mọi field tùy chọn, nhưng nếu có mặt thì phải hợp lệ
// (null cũng bị từ chối, vì legacy sẽ lỗi NOT NULL ở DB).
export class UpdateBranchDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  code?: string;

  @ApiPropertyOptional({ maxLength: 255 })
  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional()
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;

  /** Số chi nhánh 2 chữ số. Không gửi thì giữ nguyên; không cho xóa trống (`null`, `''`). */
  @ApiPropertyOptional({ example: '01' })
  @ValidateIf((_, value) => value !== undefined)
  @IsString({ message: 'branchNo không được để trống' })
  @Matches(BRANCH_NO_PATTERN, { message: 'branchNo phải gồm đúng 2 chữ số' })
  branchNo?: string;

  @ExtraDataField()
  extraData?: Record<string, unknown>;
}

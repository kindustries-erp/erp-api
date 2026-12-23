import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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

// Body của POST /api/v2/branches. Không dùng trực tiếp làm @Body() vì
// ValidationPipe toàn cục có forbidNonWhitelisted; xem ParseBranchBodyPipe.
export class CreateBranchDto {
  @ApiProperty({ maxLength: 100 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  code: string;

  @ApiProperty({ maxLength: 255 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @ApiPropertyOptional({ default: true })
  @ValidateIf((_, value) => value !== undefined)
  @IsBoolean()
  is_active?: boolean;

  /** Số chi nhánh 2 chữ số (bắt buộc), phần `XX` của mã tài khoản con `<gốc><XX><Y>`. */
  @ApiProperty({ example: '01' })
  @IsString({ message: 'branchNo là bắt buộc' })
  @Matches(BRANCH_NO_PATTERN, { message: 'branchNo phải gồm đúng 2 chữ số' })
  branchNo: string;

  @ExtraDataField()
  extraData?: Record<string, unknown>;
}

// Type đầu vào cho tầng service/facade (giữ permissive để không đổi contract runtime).
export type CreateBranchInput = Record<string, unknown> & {
  code?: unknown;
  name?: unknown;
  is_active?: unknown;
  branchNo?: unknown;
};

export type UpdateBranchInput = CreateBranchInput;

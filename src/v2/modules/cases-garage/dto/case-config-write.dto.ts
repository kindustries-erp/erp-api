import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateIf,
} from 'class-validator';

/** Cấu hình ERP của vụ việc. Field không gửi giữ nguyên. */
export class UpdateCaseConfigDto {
  @ApiPropertyOptional({
    nullable: true,
    description: 'null kèm không gửi mã: bỏ phân loại',
  })
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Mã phân loại; bị bỏ qua khi có categoryId',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  classification?: string | null;

  // Cờ không nhận null: chỉ bỏ qua kiểm tra khi không gửi.
  @ApiPropertyOptional()
  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  excludeFromReports?: boolean;

  @ApiPropertyOptional({
    description:
      'Xe ngoài (OJ) luôn theo hóa đơn đầu ra, giá trị gửi bị bỏ qua',
  })
  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  excludeFromDebt?: boolean;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  internalNotes?: string | null;

  @ApiPropertyOptional({
    description:
      'Khóa là id hoặc mã định nghĩa của GARAGE_CASE; giá trị rỗng là xóa',
  })
  @ValidateIf((_o, v) => v !== undefined)
  @IsObject()
  customAttributes?: Record<string, unknown>;
}

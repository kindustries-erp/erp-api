import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';

/** Query của `POST /api/v2/employees/import`. */
export class ImportEmployeesQueryDto {
  @ApiPropertyOptional({
    description: 'true: chỉ kiểm tra và trả bản xem trước, không ghi DB',
    default: false,
  })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  dryRun?: boolean;
}

/** Field chữ gửi kèm file (multipart) của `POST /api/v2/employees/import`. */
export class ImportEmployeesBodyDto {
  @ApiPropertyOptional({
    description:
      'JSON bản sửa trên giao diện: { cells: { "<dòng>": { "<key cột>": "<giá trị>" | null } }, skipRows: [<dòng>] }',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2_000_000)
  overrides?: string;
}

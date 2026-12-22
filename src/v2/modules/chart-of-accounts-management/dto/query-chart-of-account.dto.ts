import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { TableQueryDto } from '@/common/dto/table-query.dto';

export class QueryChartOfAccountDto extends TableQueryDto {
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  isActive?: string;

  /** `true`: chỉ lấy tài khoản hạch toán được (bỏ tài khoản mẹ đã tách). */
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  postableOnly?: string;
}

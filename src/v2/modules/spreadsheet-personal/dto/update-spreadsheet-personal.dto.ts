import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsEnum, IsISO8601, IsOptional } from 'class-validator';

import { TableQueryDto } from '@/common/dto/table-query.dto';
import { SpreadsheetPersonalDeletedFilter } from '../enums/spreadsheet-personal-deleted-filter.enum';
import { CreateSpreadsheetPersonalDto } from './create-spreadsheet-personal.dto';

export class UpdateSpreadsheetPersonalDto extends PartialType(
  CreateSpreadsheetPersonalDto,
) {
  /**
   * `updatedAt` của bản client đang sửa. Có gửi mà server đã đổi thì trả 409
   * (tránh tab cũ ghi đè bản mới hơn). Không gửi thì ghi đè như trước.
   */
  @ApiPropertyOptional({ example: '2026-12-09T10:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  expectedUpdatedAt?: string;
}

export class QuerySpreadsheetPersonalDto extends TableQueryDto {
  @ApiPropertyOptional({ enum: SpreadsheetPersonalDeletedFilter })
  @IsOptional()
  @IsEnum(SpreadsheetPersonalDeletedFilter)
  deleted?: SpreadsheetPersonalDeletedFilter;
}

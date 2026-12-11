import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';

import { OPEX_PERIOD_PATTERN } from './query-operating-expense-garage.dto';

/** Đồng bộ lại V1 → V2 cho một khoảng kỳ (YYYY-MM, gồm hai đầu); bỏ trống = toàn bộ. */
export class SyncOperatingExpensesGarageDto {
  @ApiPropertyOptional({ example: '2026-01' })
  @IsOptional()
  @Matches(OPEX_PERIOD_PATTERN)
  periodFrom?: string;

  @ApiPropertyOptional({ example: '2026-12' })
  @IsOptional()
  @Matches(OPEX_PERIOD_PATTERN)
  periodTo?: string;
}

export class SyncOperatingExpensesGarageResultDto {
  @ApiProperty({ description: 'Số dòng V1 đã chiếu (tạo hoặc cập nhật)' })
  upserted: number;

  @ApiProperty({
    description: 'Số dòng V2 nguồn KGARA_V1 đã xóa mềm vì V1 không còn',
  })
  deleted: number;
}

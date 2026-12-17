import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

import { UpdateOperatingExpenseGarageDto } from './update-operating-expense-garage.dto';
import type { RecurrenceScope } from '../rules/recurrence.rules';

export const RECURRENCE_SCOPES: readonly RecurrenceScope[] = [
  'this',
  'this_and_future',
];

/**
 * Áp lặp tháng (kiểu Google Calendar). Giá trị sửa áp cho dòng hiện tại; với `this_and_future` thì trải thêm
 * các tháng sau đến `recurrenceUntilYear/Month` (mặc định +12 tháng). Kỳ của dòng không đổi qua lệnh này.
 */
export class ApplyRecurringOperatingExpenseGarageDto extends OmitType(
  UpdateOperatingExpenseGarageDto,
  ['periodYear', 'periodMonth'] as const,
) {
  @ApiProperty({ enum: RECURRENCE_SCOPES })
  @IsIn(RECURRENCE_SCOPES)
  scope: RecurrenceScope;
}

export class ApplyRecurringResultDto {
  @ApiProperty()
  updated: number;

  @ApiProperty()
  created: number;

  @ApiProperty()
  total: number;

  @ApiPropertyOptional()
  anchorId?: string;
}

import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export class GarageDepreciationQueryDto {
  @ApiProperty({ example: '2027-01' })
  @Matches(MONTH, { message: 'Tháng phải có dạng YYYY-MM' })
  from: string;

  @ApiProperty({ example: '2027-12' })
  @Matches(MONTH, { message: 'Tháng phải có dạng YYYY-MM' })
  to: string;
}

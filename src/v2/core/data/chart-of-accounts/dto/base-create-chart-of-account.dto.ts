import { IsOptional, IsString } from 'class-validator';

/** DTO tạo mới nền họ chart-of-accounts-core. Module con extend để thêm trường nghiệp vụ. */
export class BaseCreateChartOfAccountDto {
  @IsOptional()
  @IsString()
  notes?: string;
}

import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { TableQueryDto } from '@/common/dto/table-query.dto';
import {
  DEBT_SHARED_GROUP_BY,
  type DebtGroupBy,
} from '../helpers/debt-group.sql';

/** Tham số danh sách vụ việc theo mốc thời gian. `page`, `pageSize`, `search`, `sortOrder`, `date_from/to` kế thừa. */
export class QueryTimeHorizonCasesDto extends TableQueryDto {
  @ApiPropertyOptional({
    description:
      'Cột sắp xếp: agingDays, totalAmount, balanceAmount, completionDate, soChungTu, customerName',
  })
  @IsOptional()
  @IsString()
  sortBy?: string;

  @ApiPropertyOptional({
    description: 'Cách gộp bảng top: vehicle (mặc định), customer, party',
    enum: DEBT_SHARED_GROUP_BY,
  })
  @IsOptional()
  @IsIn(DEBT_SHARED_GROUP_BY)
  groupBy?: DebtGroupBy;
}

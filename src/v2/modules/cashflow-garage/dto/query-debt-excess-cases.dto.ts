import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { TableQueryDto } from '@/common/dto/table-query.dto';

/** Tham số danh sách phiếu thu/chi vượt. `page`, `pageSize`, `search`, `sortOrder`, `date_from/to` kế thừa. */
export class QueryDebtExcessCasesDto extends TableQueryDto {
  @ApiPropertyOptional({
    description:
      'Cột sắp xếp: excessAmount (mặc định), totalAmount, paidAmount, dueBaseDate, caseCode, licensePlate, partyNames',
  })
  @IsOptional()
  @IsString()
  sortBy?: string;
}

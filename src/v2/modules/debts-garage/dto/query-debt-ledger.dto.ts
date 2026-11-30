import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { TableQueryDto } from '@/common/dto/table-query.dto';

const LEDGER_PARTY_TYPES = [
  'CUSTOMER',
  'INSURER',
  'SUPPLIER',
  'COMMISSION_BROKER',
  'COMMISSION_ASSESSOR',
];

/** Tham số list sổ nợ garage; `page`, `pageSize`, `search`, bộ lọc cột kế thừa từ `TableQueryDto` (`status` có sẵn ở `PaginationDto`, service chỉ nhận OPEN/SETTLED/VOID). */
export class QueryDebtLedgerDto extends TableQueryDto {
  @ApiPropertyOptional({ enum: ['RECEIVABLE', 'PAYABLE'] })
  @IsOptional()
  @IsIn(['RECEIVABLE', 'PAYABLE'])
  direction?: 'RECEIVABLE' | 'PAYABLE';

  @ApiPropertyOptional({ enum: LEDGER_PARTY_TYPES })
  @IsOptional()
  @IsIn(LEDGER_PARTY_TYPES)
  partyType?: string;

  @ApiPropertyOptional({ description: 'Chỉ khoản nợ của vụ việc này' })
  @IsOptional()
  @IsUUID()
  caseId?: string;
}

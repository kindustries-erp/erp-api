import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { TableQueryDto } from '@/common/dto/table-query.dto';
import { PARTNER_SCOPE_GROUPS } from '../contracts/business-partner.contract';

const GROUP = `(${PARTNER_SCOPE_GROUPS.join('|')})`;

export class QueryBusinessPartnerDto extends TableQueryDto {
  @ApiPropertyOptional({
    description: `Chỉ lấy đối tác thuộc một trong các phân hệ này, cách nhau bằng dấu phẩy (${PARTNER_SCOPE_GROUPS.join(', ')})`,
  })
  @IsOptional()
  @Matches(new RegExp(`^${GROUP}(,${GROUP})*$`), {
    message: 'groupKey không hợp lệ',
  })
  groupKey?: string;
}

import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';

import { TableQueryDto } from '@/common/dto/table-query.dto';

export const GARAGE_ITEM_INVOICE_ONLY_MODES = ['include', 'only'] as const;

export class QueryGarageItemDto extends TableQueryDto {
  @ApiPropertyOptional({
    enum: GARAGE_ITEM_INVOICE_ONLY_MODES,
    description:
      'Món chỉ có trên hóa đơn (không vào kho thật). Mặc định ẩn; `include` lấy cả, `only` chỉ lấy các món này.',
  })
  @IsOptional()
  @IsIn(GARAGE_ITEM_INVOICE_ONLY_MODES)
  invoiceOnly?: (typeof GARAGE_ITEM_INVOICE_ONLY_MODES)[number];
}

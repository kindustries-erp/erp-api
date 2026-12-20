import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';

import { QueryStockVoucherDto } from '@/v2/core/flows/inventory-movements';

/** Query danh sách phiếu xuất kho Garage: thêm lọc theo chứng từ nguồn (phiếu dịch vụ). */
export class QueryInventoryMovementsGarageIssueDto extends QueryStockVoucherDto {
  @ApiPropertyOptional({ description: 'Id chứng từ nguồn sinh ra phiếu xuất' })
  @IsOptional()
  @IsUUID()
  sourceId?: string;
}

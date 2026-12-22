import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

import { FlowCommandDto } from '@/v2/core/flows/base';

/** Gắn phiếu thu chi garage vào một dòng tiền V2 (sao kê NH hoặc sổ quỹ). */
export class LinkGarageManagementDto extends FlowCommandDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Id dòng tiền ở cashflow_vouchers_management',
  })
  @IsUUID('all')
  managementVoucherId: string;
}

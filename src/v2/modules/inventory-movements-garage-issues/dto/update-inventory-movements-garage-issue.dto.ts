import { ApiProperty, PartialType } from '@nestjs/swagger';
import { IsUUID, ValidateIf } from 'class-validator';
import { CreateInventoryMovementsGarageIssueDto } from './create-inventory-movements-garage-issue.dto';

/** Sửa phiếu nháp: mọi trường tùy chọn; gửi `lines` thì thay toàn bộ dòng. */
export class UpdateInventoryMovementsGarageIssueDto extends PartialType(
  CreateInventoryMovementsGarageIssueDto,
) {}

/** Đổi kho lấy hàng của phiếu xuất sinh từ phiếu dịch vụ. */
export class ChangeGarageIssueWarehouseDto {
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Kho lấy hàng; null là kho xưởng trước rồi kho chính',
  })
  @ValidateIf((dto: ChangeGarageIssueWarehouseDto) => dto.warehouseId !== null)
  @IsUUID()
  warehouseId: string | null;
}

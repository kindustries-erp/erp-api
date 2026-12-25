import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import {
  BaseCreateStockVoucherDto,
  BaseCreateStockVoucherLineDto,
  StockVoucherListItemResponseDto,
  StockVoucherLineResponseDto,
} from '@/v2/core/flows/inventory-movements';

/** Dòng điều chuyển: mã hàng và số lượng. Giá vốn do sổ kho tính, không nhập. */
export class CreateInventoryMovementsGarageTransferLineDto extends BaseCreateStockVoucherLineDto {}

/** Tạo phiếu điều chuyển ở trạng thái nháp. Bỏ trống số phiếu thì hệ thống tự sinh. */
export class CreateInventoryMovementsGarageTransferDto extends BaseCreateStockVoucherDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  voucherNo?: string;

  @ApiProperty()
  @IsDateString()
  voucherDate: string;

  @ApiPropertyOptional({
    description: 'Chi nhánh gửi; trống thì chi nhánh mặc định',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    description: 'Chi nhánh nhận; trống thì cùng chi nhánh gửi',
  })
  @IsOptional()
  @IsUUID()
  toBranchId?: string;

  @ApiProperty({ description: 'Kho gửi, thuộc chi nhánh gửi' })
  @IsUUID()
  fromWarehouseId: string;

  @ApiProperty({ description: 'Kho nhận, thuộc chi nhánh nhận' })
  @IsUUID()
  toWarehouseId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  remarks?: string;

  @ApiPropertyOptional({
    type: [CreateInventoryMovementsGarageTransferLineDto],
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateInventoryMovementsGarageTransferLineDto)
  lines?: CreateInventoryMovementsGarageTransferLineDto[];
}

/** Sửa phiếu nháp: mọi trường tùy chọn; gửi `lines` thì thay toàn bộ dòng. */
export class UpdateInventoryMovementsGarageTransferDto extends PartialType(
  CreateInventoryMovementsGarageTransferDto,
) {}

export class GarageTransferListItemResponseDto extends StockVoucherListItemResponseDto {
  @ApiProperty() toBranchId: string;
  @ApiProperty() fromWarehouseId: string;
  @ApiProperty() toWarehouseId: string;
  @ApiProperty({ description: 'Khác chi nhánh: phải gửi rồi nhận' })
  crossBranch: boolean;
  @ApiPropertyOptional({ nullable: true, type: Date }) sentAt: Date | null;
  @ApiPropertyOptional({ nullable: true, type: Date }) receivedAt: Date | null;
}

export class GarageTransferResponseDto extends GarageTransferListItemResponseDto {
  @ApiProperty({ type: [StockVoucherLineResponseDto] })
  lines: StockVoucherLineResponseDto[];
}

import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { BaseCreateStockVoucherDto } from '@/v2/core/flows/inventory-movements';
import { BaseCreateStockVoucherLineDto } from '@/v2/core/flows/inventory-movements';

export class CreateInventoryMovementsGarageReceiptLineDto extends BaseCreateStockVoucherLineDto {}

/** Tạo phiếu nhập kho Garage ở trạng thái nháp. Bỏ trống số phiếu thì hệ thống tự sinh. */
export class CreateInventoryMovementsGarageReceiptDto extends BaseCreateStockVoucherDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  voucherNo?: string;

  @ApiProperty()
  @IsDateString()
  voucherDate: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Kho của phiếu; trống thì theo kho mặc định của chi nhánh',
  })
  @IsOptional()
  @IsUUID()
  warehouseId?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  partnerName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  remarks?: string;

  @ApiPropertyOptional({ type: [CreateInventoryMovementsGarageReceiptLineDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateInventoryMovementsGarageReceiptLineDto)
  lines?: CreateInventoryMovementsGarageReceiptLineDto[];
}

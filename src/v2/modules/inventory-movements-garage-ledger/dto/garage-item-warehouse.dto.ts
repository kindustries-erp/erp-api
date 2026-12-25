import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class QueryGarageStockStatsDto {
  @ApiPropertyOptional({ description: 'Chỉ tính số liệu của một kho' })
  @IsOptional()
  @IsUUID()
  warehouseId?: string;
}

export class QueryGarageItemWarehouseDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  itemCode: string;
}

/** Số lượng của một mã hàng ở một kho. */
export class GarageItemWarehouseDto {
  @ApiProperty() warehouseId: string;
  @ApiProperty() code: string;
  @ApiProperty() name: string;
  @ApiProperty() purpose: string;
  @ApiProperty() branchId: string;
  @ApiPropertyOptional({ nullable: true, type: String })
  branchName: string | null;
  @ApiProperty() qtyOnHand: number;
  @ApiProperty({ description: 'Trong đó số lượng hàng có hóa đơn' })
  qtyWithInvoice: number;
}

export class GarageItemWarehouseListDto {
  @ApiProperty({ type: [GarageItemWarehouseDto] })
  items: GarageItemWarehouseDto[];
}

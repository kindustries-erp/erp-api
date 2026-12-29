import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { TableQueryDto } from '@/common/dto/table-query.dto';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { ExtraDataField } from '@/v2/core/platform/base/dto/extra-data.decorator';

export class GarageProcurementOrderLineDto {
  @ApiProperty({ enum: ['GOODS', 'SERVICE', 'EXPENSE'] })
  @IsIn(['GOODS', 'SERVICE', 'EXPENSE'])
  lineType: 'GOODS' | 'SERVICE' | 'EXPENSE';

  @ApiPropertyOptional() @IsOptional() @IsUUID() itemId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(128)
  itemCode?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  itemName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  qtyOrdered: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  unitPrice?: number;

  @ApiPropertyOptional({ description: 'Dòng PR nguồn, bắt buộc khi đơn có PR' })
  @IsOptional()
  @IsUUID()
  requestLineId?: string;
  @ExtraDataField()
  extraData?: Record<string, unknown>;
}

export class CreateProcurementOrderDto {
  @ApiPropertyOptional({ description: 'Chi nhánh (có thể để trống)' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  branchName?: string;
  @ApiProperty() @IsDateString() orderDate: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() expectedDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() supplierId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  supplierName?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() requestId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() remarks?: string;
  @ApiPropertyOptional({ description: 'Số hóa đơn của NCC' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierInvoiceNo?: string;
  @ApiPropertyOptional({ description: 'Hóa đơn mua vào gắn với đơn' })
  @IsOptional()
  @IsUUID()
  supplierInvoiceId?: string;
  @ExtraDataField()
  extraData?: Record<string, unknown>;

  @ApiProperty({ type: [GarageProcurementOrderLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => GarageProcurementOrderLineDto)
  lines: GarageProcurementOrderLineDto[];
}

/** Tạo đơn mua rồi gửi duyệt/ghi nhận trong một bước. `approverId` bắt buộc khi khóa duyệt bật. */
export class CreateAndConfirmProcurementOrderDto extends CreateProcurementOrderDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  approverId?: string;
}

export class ReplaceOrderLinesDto {
  @ApiProperty({ type: [GarageProcurementOrderLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => GarageProcurementOrderLineDto)
  lines: GarageProcurementOrderLineDto[];
}

export class AcceptServiceItemDto {
  @ApiProperty() @IsUUID() orderLineId: string;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  qty: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class AcceptServicesDto {
  @ApiProperty({ type: [AcceptServiceItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AcceptServiceItemDto)
  items: AcceptServiceItemDto[];
}

/** Sửa đầu đơn khi còn nháp. Mọi trường đều tùy chọn; chỉ trường được gửi mới được ghi. */
export class UpdateProcurementOrderHeaderDto {
  @ApiPropertyOptional({
    nullable: true,
    description: 'Chi nhánh (null = bỏ trống). Chỉ khi DRAFT.',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  branchName?: string | null;

  @ApiPropertyOptional() @IsOptional() @IsDateString() orderDate?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsDateString()
  expectedDate?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsUUID()
  supplierId?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  supplierName?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  remarks?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Số hóa đơn của NCC' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  supplierInvoiceNo?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Hóa đơn mua vào gắn với đơn; null để gỡ',
  })
  @IsOptional()
  @IsUUID()
  supplierInvoiceId?: string | null;

  /** Merge cấp 1 với dữ liệu hiện có; giá trị null xóa key. */
  @ExtraDataField()
  extraData?: Record<string, unknown>;
}

/** Cập nhật đơn nháp (đầu đơn + dòng) rồi gửi duyệt/ghi nhận trong một bước. */
export class UpdateAndConfirmProcurementOrderDto extends UpdateProcurementOrderHeaderDto {
  @ApiProperty({ type: [GarageProcurementOrderLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => GarageProcurementOrderLineDto)
  lines: GarageProcurementOrderLineDto[];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  approverId?: string;
}

export class ListProcurementOrdersDto extends TableQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo chi nhánh' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    enum: ['only'],
    description:
      'only: chỉ liệt kê đơn đã xóa mềm (cần quyền purge để xóa cứng)',
  })
  @IsOptional()
  @IsIn(['only'])
  deleted?: 'only';

  @ApiPropertyOptional({ description: 'Lọc theo nhà cung cấp' })
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiPropertyOptional({ description: 'Ngày lập từ (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @ApiPropertyOptional({ description: 'Ngày lập đến (YYYY-MM-DD)' })
  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  pageSize?: number = 20;
}

export class SetSupplierInvoiceDto {
  @ApiProperty({
    nullable: true,
    description: 'Hóa đơn mua vào gắn với đơn; null để gỡ',
  })
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  supplierInvoiceId: string | null;
}

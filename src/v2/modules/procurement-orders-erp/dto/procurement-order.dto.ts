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
import { ASSET_CLASSES, type AssetClass } from '../helpers/asset-lines.rules';
import { ExtraDataField } from '@/v2/core/platform/base/dto/extra-data.decorator';

export class ProcurementOrderLineDto {
  @ApiProperty({ enum: ['GOODS', 'SERVICE', 'ASSET', 'ASSET_COST'] })
  @IsIn(['GOODS', 'SERVICE', 'ASSET', 'ASSET_COST'])
  lineType: 'GOODS' | 'SERVICE' | 'ASSET' | 'ASSET_COST';

  @ApiPropertyOptional({
    enum: ASSET_CLASSES,
    description:
      'Bắt buộc với dòng ASSET: tài sản cố định hoặc công cụ dụng cụ',
  })
  @IsOptional()
  @IsIn(ASSET_CLASSES)
  assetClass?: AssetClass;

  @ApiPropertyOptional({ description: 'Nhóm tài sản của dòng ASSET' })
  @IsOptional()
  @IsUUID()
  assetCategoryId?: string;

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
  @ApiPropertyOptional({
    description:
      'Chi nhánh; trống thì lấy chi nhánh đang chọn trên thanh đầu trang',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;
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
  @ExtraDataField()
  extraData?: Record<string, unknown>;

  @ApiProperty({ type: [ProcurementOrderLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ProcurementOrderLineDto)
  lines: ProcurementOrderLineDto[];
}

/** Tạo đơn mua rồi gửi duyệt/ghi nhận trong một bước. `approverId` bắt buộc khi khóa duyệt bật. */
export class CreateAndConfirmProcurementOrderDto extends CreateProcurementOrderDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  approverId?: string;
}

export class ReplaceOrderLinesDto {
  @ApiProperty({ type: [ProcurementOrderLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ProcurementOrderLineDto)
  lines: ProcurementOrderLineDto[];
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

  @ApiPropertyOptional({
    enum: ['PENDING', 'NONE'],
    default: 'PENDING',
    description:
      'PENDING: có hoặc chờ hóa đơn (treo 335). NONE: không có hóa đơn (ghi 331, sổ không hóa đơn).',
  })
  @IsOptional()
  @IsIn(['PENDING', 'NONE'])
  invoiceStatus?: 'PENDING' | 'NONE';

  @ApiPropertyOptional({
    description: 'Ngày nhận YYYY-MM-DD (ngày hạch toán); trống là hôm nay',
  })
  @IsOptional()
  @IsDateString({ strict: true })
  receivedDate?: string;
}

export class ReceiveGoodsDto {
  @ApiProperty({ type: [AcceptServiceItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => AcceptServiceItemDto)
  items: AcceptServiceItemDto[];
}

/** Sửa đầu đơn khi còn nháp. Mọi trường đều tùy chọn; chỉ trường được gửi mới được ghi. */
export class UpdateProcurementOrderHeaderDto {
  @ApiPropertyOptional({ description: 'Chi nhánh. Chỉ khi DRAFT.' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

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

  /** Merge cấp 1 với dữ liệu hiện có; giá trị null xóa key. */
  @ExtraDataField()
  extraData?: Record<string, unknown>;
}

/** Cập nhật đơn nháp (đầu đơn + dòng) rồi gửi duyệt/ghi nhận trong một bước. */
export class UpdateAndConfirmProcurementOrderDto extends UpdateProcurementOrderHeaderDto {
  @ApiProperty({ type: [ProcurementOrderLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ProcurementOrderLineDto)
  lines: ProcurementOrderLineDto[];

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

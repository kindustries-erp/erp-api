import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ExtraDataField } from '@/v2/core/platform/base/dto/extra-data.decorator';
import {
  GARAGE_PHONE_MESSAGE,
  toGaragePhone,
} from '@/v2/modules/customers-garage/dto/garage-customer.dto';
import { GARAGE_PHONE_PATTERN } from '@/v2/modules/customers-garage/helpers/garage-customer-phone';
import { CaseStatus } from '../entities/case-garage.enums';
import { CaseQuoteInputDto } from './case-quote-input.dto';
import { COMPLETION_NOTE_MAX } from './case-config-write.dto';
import { CaseServiceLineDto } from './case-service-line.dto';

/** Tạo vụ việc nhập tay (origin NATIVE). Chi nhánh lấy từ `branchId`, không theo header chi nhánh đang chọn. */
export class CreateCaseDto {
  @ApiPropertyOptional({
    description:
      'Chi nhánh ERP của phiếu. Bỏ trống thì lấy chi nhánh mặc định của garage (PQ)',
  })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    description:
      'Bỏ trống thì hệ thống tự sinh GR-PDVYYMM-XXXX (xe ngoài OJ: OJ-PDVYYMM-XXXX)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  caseCode?: string;

  @ApiProperty() @IsString() @MaxLength(50) licensePlate: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  chassisNumber?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  vehicleBrandCode?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  vehicleBrandName?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  vehicleModelCode?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  vehicleModelName?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1900)
  @Max(2100)
  manufactureYear?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  customerCode?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  customerName?: string;
  /**
   * Bắt buộc khi tạo qua API (không có `@IsOptional`); khi sửa thì không bắt buộc (PartialType).
   * Nhận 0912…, +84…; lưu dạng 84 + 9 số. Luồng nội bộ (thêm nhanh xe ở bảng xưởng) có thể bỏ trống.
   */
  @ApiProperty({ example: '84912345678' })
  @Transform(toGaragePhone)
  @IsString()
  @Matches(GARAGE_PHONE_PATTERN, { message: GARAGE_PHONE_MESSAGE })
  customerPhone?: string;
  @ApiPropertyOptional({
    description:
      'Khách garage đã chọn; bỏ trống thì server tìm theo SĐT, chưa có thì tạo',
  })
  @IsOptional()
  @IsUUID()
  customerId?: string | null;
  @ApiPropertyOptional({ description: 'Tên khách in trên phiếu' })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  voucherCustomerName?: string;
  @ApiPropertyOptional({ description: 'CCCD khách hàng (xuất hóa đơn)' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  customerIdentityNumber?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  payerCode?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  payerName?: string;
  @ApiPropertyOptional({ description: 'MST công ty bảo hiểm (xuất hóa đơn)' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  insurerTaxCode?: string;
  @ApiPropertyOptional({
    description: 'Địa chỉ công ty bảo hiểm (xuất hóa đơn)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  insurerAddress?: string;

  @ApiPropertyOptional() @IsOptional() @IsDateString() startedAt?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expectedCompletionAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() requestDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() diagnosis?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  advisorCode?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  advisorName?: string;

  @ApiPropertyOptional() @IsOptional() @IsDateString() issuedAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() receivedAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() completedAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() deliveredAt?: string;

  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  classification?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  excludeFromReports?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() excludeFromDebt?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() internalNotes?: string;

  @ExtraDataField()
  extraData?: Record<string, unknown>;

  @ApiPropertyOptional({ type: [CaseServiceLineDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CaseServiceLineDto)
  services?: CaseServiceLineDto[];

  @ApiPropertyOptional({
    type: CaseQuoteInputDto,
    description:
      'Đầu phiếu báo giá, chỉ phiếu NATIVE. Field không gửi giữ nguyên, null là xóa; null cả nhóm là xóa hết',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => CaseQuoteInputDto)
  quote?: CaseQuoteInputDto | null;
}

/**
 * Sửa header vụ việc. Xe NATIVE sửa mọi field; xe KGARA_SYNC sửa đè được mọi field có nguồn KGara
 * (giá trị lưu ở v2, không ghi ngược KGara), trừ định danh/nguồn và tiền công nợ (400 ở `case-origin.guard`).
 */
export class UpdateCaseDto extends PartialType(
  OmitType(CreateCaseDto, ['branchId'] as const),
) {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  classificationManuallyCleared?: boolean;
}

export class UpdateCaseStatusDto {
  @ApiProperty({ enum: CaseStatus }) @IsEnum(CaseStatus) status: CaseStatus;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Ghi chú sửa chữa, chỉ ghi khi chuyển sang COMPLETED; chuỗi rỗng hoặc null là xóa, không gửi là giữ nguyên',
  })
  @IsOptional()
  @IsString()
  @MaxLength(COMPLETION_NOTE_MAX)
  completionNote?: string | null;
}

/** Về giá trị KGara: danh sách khóa cần về; bỏ trống thì về mọi field đang sửa đè. */
export class RevertFieldsDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  fields?: string[];
}

/** Xem trước mã kế tiếp: phân loại quyết định tiền tố GR hay OJ. */
export class NextCaseCodeQueryDto {
  @ApiPropertyOptional({ description: 'Phân loại; OJ thì mã OJ-PDV...' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  classification?: string;

  @ApiPropertyOptional({
    description: 'Danh mục phân loại (danh mục OJ → OJ-PDV...)',
  })
  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

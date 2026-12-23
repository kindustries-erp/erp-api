import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
} from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import { GarageCashflowQrFieldsDto } from './cashflow-qr-fields.dto';

export const GARAGE_VOUCHER_TYPES = ['RECEIPT', 'PAYMENT'] as const;
export const GARAGE_VOUCHER_STATUSES = [
  'EXPECTED',
  'PENDING',
  'APPROVED',
  'PAID',
  'CANCELLED',
] as const;
export const GARAGE_PAYER_TYPES = ['KH', 'BH'] as const;
/** Số phiếu dịch vụ tối đa một phiếu thu chi được cấn trừ. */
export const GARAGE_VOUCHER_MAX_CASE_SPLITS = 20;

/** Một dòng cấn trừ: phiếu dịch vụ và số tiền trừ vào phiếu đó. */
export class CashflowVoucherCaseSplitDto {
  @ApiProperty({ description: 'Id phiếu dịch vụ' })
  @IsUUID()
  caseId: string;

  @ApiProperty({ description: 'Số tiền cấn vào phiếu dịch vụ, lớn hơn 0' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;
}

/**
 * Tạo phiếu thu chi garage. Mọi trường đều whitelist; không nhận `branch`, `source`, `createdBy` từ client.
 * Thông tin chuyển khoản `qr*` dùng chung kiểm tra với phiếu V1 (`GarageCashflowQrFieldsDto`).
 */
export class CreateCashflowVoucherGarageDto extends GarageCashflowQrFieldsDto {
  @ApiPropertyOptional({
    description: 'true: chạy thử, trả kết quả và lỗi nhưng không ghi gì',
  })
  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;

  @ApiProperty({ enum: GARAGE_VOUCHER_TYPES })
  @IsIn(GARAGE_VOUCHER_TYPES)
  voucherType: 'RECEIPT' | 'PAYMENT';

  @ApiProperty({ description: 'Số tiền, lớn hơn 0' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  @ApiProperty({ description: 'Ngày thu chi (YYYY-MM-DD)' })
  @IsDateString({ strict: true })
  transDate: string;

  @ApiPropertyOptional({ description: 'Bỏ trống để sinh mã tự động' })
  @IsOptional()
  @IsString()
  @MaxLength(50)
  voucherCode?: string;

  @ApiPropertyOptional({ enum: GARAGE_VOUCHER_STATUSES })
  @IsOptional()
  @IsIn(GARAGE_VOUCHER_STATUSES)
  status?: (typeof GARAGE_VOUCHER_STATUSES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  caseId?: string;

  @ApiPropertyOptional({
    description:
      'Đơn mua Garage mà phiếu chi này thanh toán (chỉ phiếu chi, đơn đã phát hành, không vượt số còn phải trả)',
  })
  @IsOptional()
  @IsUUID()
  procurementOrderId?: string;

  @ApiPropertyOptional({
    type: [CashflowVoucherCaseSplitDto],
    description:
      'Cấn trừ vào nhiều phiếu dịch vụ (tổng ≤ số tiền phiếu). Có thì không gửi caseId; phiếu dịch vụ đầu là phiếu chính. Mảng rỗng khi sửa = bỏ chia.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(GARAGE_VOUCHER_MAX_CASE_SPLITS)
  @ArrayUnique((s: CashflowVoucherCaseSplitDto) => s.caseId, {
    message: 'Mỗi phiếu dịch vụ chỉ được chọn một lần',
  })
  @ValidateNested({ each: true })
  @Type(() => CashflowVoucherCaseSplitDto)
  caseSplits?: CashflowVoucherCaseSplitDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  licensePlate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(50)
  paymentMethod?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  paymentContent?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  partnerName?: string;

  @ApiPropertyOptional({
    enum: GARAGE_PAYER_TYPES,
    description: 'Bên trả: KH hoặc BH',
  })
  @IsOptional()
  @IsIn(GARAGE_PAYER_TYPES)
  payerType?: 'KH' | 'BH';

  @ApiPropertyOptional({ description: 'Ghi chú của phiếu' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;
}

/** Sửa phiếu còn nháp: không đổi loại phiếu, mã, trạng thái (trạng thái đổi qua lệnh riêng). */
export class UpdateCashflowVoucherGarageDto extends PartialType(
  OmitType(CreateCashflowVoucherGarageDto, [
    'voucherType',
    'voucherCode',
    'status',
    'procurementOrderId',
  ] as const),
) {}

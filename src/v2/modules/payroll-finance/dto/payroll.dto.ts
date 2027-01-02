import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ITEM_KINDS,
  type ItemKind,
  TAX_METHODS,
  type TaxMethod,
} from '@/v2/core/engines/payroll';
import { SUMMARY_GROUPS, type SummaryGroup } from '../payroll.types';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONTH_MESSAGE = { message: 'Tháng phải có dạng YYYY-MM' };
/** 10 tỷ: chặn gõ thừa số 0. */
export const MAX_AMOUNT = 10_000_000_000;

export class PayrollPeriodDto {
  @ApiProperty({ example: '2027-01' })
  @Matches(MONTH, MONTH_MESSAGE)
  period: string;

  @ApiPropertyOptional({ description: 'Trống thì lấy chi nhánh đang chọn' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class PayrollSummaryDto {
  @ApiProperty({ example: '2027-01' })
  @Matches(MONTH, MONTH_MESSAGE)
  from: string;

  @ApiProperty({ example: '2027-12' })
  @Matches(MONTH, MONTH_MESSAGE)
  to: string;

  @ApiProperty({ enum: SUMMARY_GROUPS })
  @IsIn(SUMMARY_GROUPS)
  groupBy: SummaryGroup;

  @ApiPropertyOptional({ description: 'Trống thì lấy chi nhánh đang chọn' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ImportPayrollDto extends PayrollPeriodDto {
  @ApiPropertyOptional({ description: 'true: chỉ kiểm tra, không ghi' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  dryRun?: boolean;
}

export class ReopenRunDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Hãy nhập lý do bỏ chốt' })
  @MaxLength(500)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  reason: string;
}

export class AllowanceDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  amount: number;

  @ApiProperty()
  @IsBoolean()
  taxable: boolean;

  @ApiProperty()
  @IsBoolean()
  byWorkDays: boolean;
}

export class CostShareDto {
  @ApiProperty()
  @IsUUID()
  branchId: string;

  @ApiProperty()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(100)
  percent: number;
}

export class SaveProfileDto {
  @ApiProperty()
  @IsUUID()
  employeeId: string;

  @ApiProperty({ description: 'Chi nhánh trả lương' })
  @IsUUID()
  branchId: string;

  @ApiProperty({ example: '2027-02' })
  @Matches(MONTH, MONTH_MESSAGE)
  effectiveFrom: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  baseSalary: number;

  @ApiProperty()
  @IsBoolean()
  insured: boolean;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  insuranceSalary: number;

  @ApiProperty({ type: [AllowanceDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AllowanceDto)
  allowances: AllowanceDto[];

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(20)
  dependents: number;

  @ApiProperty({ enum: TAX_METHODS })
  @IsIn(TAX_METHODS)
  taxMethod: TaxMethod;

  @ApiProperty({ type: [CostShareDto] })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => CostShareDto)
  costSplits: CostShareDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class ProfileHistoryDto {
  @ApiProperty()
  @IsUUID()
  employeeId: string;
}

export class PayrollItemDto {
  @ApiProperty()
  @IsUUID()
  employeeId: string;

  @ApiProperty({ enum: ITEM_KINDS })
  @IsIn(ITEM_KINDS)
  kind: ItemKind;

  @ApiProperty({ description: '0: xóa khoản này' })
  @IsInt()
  @Min(0)
  @Max(MAX_AMOUNT)
  amount: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class SaveItemsDto extends PayrollPeriodDto {
  @ApiProperty({ type: [PayrollItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PayrollItemDto)
  items: PayrollItemDto[];
}

export class SendSlipsDto extends PayrollPeriodDto {
  @ApiPropertyOptional({
    description: 'Trống: gửi người chưa gửi hoặc số đã đổi',
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @IsUUID(undefined, { each: true })
  employeeIds?: string[];

  @ApiPropertyOptional({ description: 'Giải thích khi gửi lại sau khiếu nại' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reply?: string | null;
}

export class PaperSlipDto extends PayrollPeriodDto {
  @ApiProperty()
  @IsUUID()
  employeeId: string;
}

export class AnswerSlipDto {
  @ApiProperty()
  @IsBoolean()
  agree: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string | null;

  @ApiProperty({ description: 'Lần gửi đang xem' })
  @IsISO8601()
  sentAt: string;
}

export class ListPaymentsDto extends PayrollPeriodDto {
  @ApiPropertyOptional({ description: 'true: mọi phiếu chi, không chỉ lương' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  all?: boolean;
}

export class PaymentItemDto {
  @ApiProperty()
  @IsUUID()
  lineId: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(MAX_AMOUNT)
  amount: number;
}

export class MatchPaymentDto extends PayrollPeriodDto {
  @ApiProperty()
  @IsUUID()
  voucherId: string;

  @ApiProperty({ type: [PaymentItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PaymentItemDto)
  items: PaymentItemDto[];
}

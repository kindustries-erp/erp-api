import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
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
} from 'class-validator';

import {
  CASHFLOW_INVOICE_STATUSES,
  type CashflowInvoiceStatus,
} from '../constants/cashflow-invoice-status.constants';

import {
  CASHFLOW_CLASSIFICATIONS,
  CASHFLOW_PURPOSES,
  type CashflowClassification,
  type CashflowPurpose,
} from '../constants/cashflow-attributes.constants';

/** Trường chung của tạo tay và cập nhật (nhãn quản trị, không đổi số tiền). */
class CashflowManagementLabelsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string | null;

  @ApiPropertyOptional({
    description: 'Đối tác (business_partners_management)',
  })
  @IsOptional()
  @IsUUID()
  partnerId?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description: 'Rỗng = chưa gán chi nhánh',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('all', { each: true })
  branchIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Phần tiền chưa cấn vào hóa đơn có hóa đơn (true) hay không (false). Null là chưa chọn.',
  })
  @IsOptional()
  @IsBoolean()
  hasInvoice?: boolean | null;

  @ApiPropertyOptional({
    enum: CASHFLOW_INVOICE_STATUSES,
    nullable: true,
    description:
      'HAS có hóa đơn, NONE không hóa đơn, PENDING chưa có (sẽ có). Null là chưa khai. Ưu tiên hơn hasInvoice.',
  })
  @IsOptional()
  @IsIn(CASHFLOW_INVOICE_STATUSES)
  invoiceStatus?: CashflowInvoiceStatus | null;

  @ApiPropertyOptional({ enum: CASHFLOW_CLASSIFICATIONS })
  @IsOptional()
  @IsIn(CASHFLOW_CLASSIFICATIONS)
  cashflowClassification?: CashflowClassification | null;

  @ApiPropertyOptional({ enum: CASHFLOW_PURPOSES })
  @IsOptional()
  @IsIn(CASHFLOW_PURPOSES)
  cashflowPurpose?: CashflowPurpose | null;
}

/** `PATCH :id`: chỉ sửa nhãn quản trị; số tiền, ngày, diễn giải gốc của sao kê bị khóa. */
export class UpdateCashflowManagementDto extends CashflowManagementLabelsDto {}

/** `POST manual`: tạo tay một dòng sao kê NH hoặc sổ quỹ. */
export class CreateManualCashflowDto extends CashflowManagementLabelsDto {
  @ApiProperty({ enum: ['BANK', 'CASH'] })
  @IsIn(['BANK', 'CASH'])
  sourceType: 'BANK' | 'CASH';

  @ApiPropertyOptional({ description: 'Bắt buộc khi sourceType = BANK' })
  @IsOptional()
  @IsUUID()
  bankAccountId?: string;

  @ApiPropertyOptional({ description: 'Bắt buộc khi sourceType = CASH' })
  @IsOptional()
  @IsUUID()
  cashBookId?: string;

  @ApiProperty({ description: 'Thời điểm giao dịch (ISO 8601)' })
  @IsDateString()
  transactedAt: string;

  @ApiProperty({
    enum: ['IN', 'OUT'],
    description: 'IN = tiền vào, OUT = tiền ra',
  })
  @IsIn(['IN', 'OUT'])
  direction: 'IN' | 'OUT';

  @ApiProperty()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  referenceNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  correspondentName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  correspondentAccount?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  correspondentBank?: string;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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
  IsUUID,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { FlowCommandDto } from '@/v2/core/flows/base';
import { QueryManagementCandidatesDto } from '@/v2/modules/cashflow-garage/dto/query-management-candidates.dto';

export const SETTLEMENT_PAYMENT_KINDS = [
  'STATEMENT',
  'CASH',
  'VOUCHER',
] as const;
export type SettlementPaymentKind = (typeof SETTLEMENT_PAYMENT_KINDS)[number];

/** Trần hóa đơn chọn một lần; một khoản chỉ có vài hóa đơn. */
const MAX_INVOICES = 50;

export class SettlementPaymentDto {
  @ApiProperty({
    enum: SETTLEMENT_PAYMENT_KINDS,
    description:
      'STATEMENT: lập phiếu từ dòng sao kê. CASH: lập phiếu tiền mặt. VOUCHER: gắn sao kê vào phiếu đã có',
  })
  @IsIn(SETTLEMENT_PAYMENT_KINDS)
  kind: SettlementPaymentKind;

  @ApiPropertyOptional({ format: 'uuid', description: 'Dòng sao kê, sổ quỹ' })
  @ValidateIf((p: SettlementPaymentDto) => p.kind !== 'CASH')
  @IsUUID('all')
  statementId?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'Chỉ với VOUCHER' })
  @ValidateIf((p: SettlementPaymentDto) => p.kind === 'VOUCHER')
  @IsUUID('all')
  voucherId?: string;

  @ApiPropertyOptional({ description: 'Số tiền thu, chi; bỏ với VOUCHER' })
  @ValidateIf((p: SettlementPaymentDto) => p.kind !== 'VOUCHER')
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount?: number;

  @ApiPropertyOptional({
    example: '2026-12-28',
    description: 'Ngày thu chi tiền mặt; dòng sao kê thì lấy ngày của dòng',
  })
  @ValidateIf((p: SettlementPaymentDto) => p.kind === 'CASH')
  @IsDateString({ strict: true })
  transDate?: string;
}

export class SettlementInvoiceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('all')
  invoiceId: string;

  @ApiProperty({ description: 'Số tiền cấn vào khoản' })
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;
}

export class SettleDebtDto extends FlowCommandDto {
  @ApiProperty({ format: 'uuid', description: 'Khoản nợ garage' })
  @IsUUID('all')
  debtId: string;

  @ApiPropertyOptional({ type: SettlementPaymentDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => SettlementPaymentDto)
  payment?: SettlementPaymentDto;

  @ApiPropertyOptional({ type: [SettlementInvoiceDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_INVOICES)
  @ArrayUnique((i: SettlementInvoiceDto) => i.invoiceId, {
    message: 'Mỗi hóa đơn chỉ được chọn một lần',
  })
  @ValidateNested({ each: true })
  @Type(() => SettlementInvoiceDto)
  invoices?: SettlementInvoiceDto[];

  @ApiPropertyOptional({
    description: 'true: chỉ cấn sao kê với hóa đơn đang có của khoản',
  })
  @IsOptional()
  @IsBoolean()
  netting?: boolean;
}

export class ReleaseDebtDto extends FlowCommandDto {
  @ApiProperty({ format: 'uuid', description: 'Khoản nợ garage' })
  @IsUUID('all')
  debtId: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Phiếu thu chi cần gỡ khỏi sao kê, hoặc cần hủy',
  })
  @IsOptional()
  @IsUUID('all')
  voucherId?: string;

  @ApiPropertyOptional({ description: 'true: hủy phiếu, nợ tăng lại' })
  @IsOptional()
  @IsBoolean()
  cancelVoucher?: boolean;

  @ApiPropertyOptional({
    type: [String],
    description: 'Lần cấn hóa đơn vào khoản cần gỡ',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_INVOICES)
  @IsUUID('all', { each: true })
  allocationIds?: string[];
}

export class QuerySettlementStatementsDto extends QueryManagementCandidatesDto {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Phiếu đã có cần gắn sao kê; bỏ trống khi lập phiếu mới',
  })
  @IsOptional()
  @IsUUID('all')
  voucherId?: string;
}

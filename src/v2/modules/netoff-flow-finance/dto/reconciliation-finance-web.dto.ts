import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import {
  FINANCE_WEB_FIELDS,
  FINANCE_WEB_INVOICE_FIELDS,
  type FinanceWebField,
  type FinanceWebInvoiceField,
} from '../helpers/reconciliation-finance-web.types';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/** Số mục tối đa đang điền trong một nháp. */
export const FINANCE_WEB_DRAFT_MAX_ROWS = 5000;

const of =
  (...kinds: string[]) =>
  (row: FinanceWebDraftRowDto) =>
    kinds.includes(row.kind);

/** Ô của dòng tiền đi với FIELD, ô của hóa đơn đi với INVOICE. */
const IsFieldOfKind = () =>
  ValidateBy({
    name: 'isFieldOfKind',
    validator: {
      validate: (value: string, args) =>
        (
          ((args?.object as FinanceWebDraftRowDto).kind === 'INVOICE'
            ? FINANCE_WEB_INVOICE_FIELDS
            : FINANCE_WEB_FIELDS) as readonly string[]
        ).includes(value),
      defaultMessage: () => 'field không hợp lệ với kind',
    },
  });

export class OpenFinanceWebSessionDto {
  @ApiProperty({ enum: ['BANK', 'CASH'] })
  @IsIn(['BANK', 'CASH'])
  sourceType: 'BANK' | 'CASH';

  @ApiProperty({ example: '2026-12-01' })
  @Matches(DATE_ONLY)
  dateFrom: string;

  @ApiProperty({ example: '2026-12-31' })
  @Matches(DATE_ONLY)
  dateTo: string;
}

export class FinanceWebVersionDto {
  @ApiProperty({ description: 'Bản nháp người dùng đang xem' })
  @IsInt()
  @Min(0)
  version: number;
}

/** Một mục nháp; trường nào bắt buộc tùy `kind`. */
export class FinanceWebDraftRowDto {
  @ApiProperty()
  @IsString()
  @MaxLength(120)
  id: string;

  @ApiProperty({ enum: ['LINK', 'FIELD', 'INVOICE', 'MEMO'] })
  @IsIn(['LINK', 'FIELD', 'INVOICE', 'MEMO'])
  kind: 'LINK' | 'FIELD' | 'INVOICE' | 'MEMO';

  @ApiPropertyOptional()
  @ValidateIf(of('LINK', 'FIELD'))
  @IsUUID()
  sourceId?: string;

  @ApiPropertyOptional()
  @ValidateIf(of('LINK', 'INVOICE'))
  @IsUUID()
  invoiceId?: string;

  @ApiPropertyOptional({ description: 'Số muốn cấn; 0 = gỡ' })
  @ValidateIf(of('LINK'))
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  amount?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiPropertyOptional({
    enum: [...FINANCE_WEB_FIELDS, ...FINANCE_WEB_INVOICE_FIELDS],
    description: 'Hai tên bắt đầu bằng `invoice` chỉ dùng với kind INVOICE',
  })
  @ValidateIf(of('FIELD', 'INVOICE'))
  @IsFieldOfKind()
  field?: FinanceWebField | FinanceWebInvoiceField;

  @ApiPropertyOptional({ description: 'null = xóa trắng ô' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  value?: string | null;

  @ApiPropertyOptional({ description: 'Ghi chú riêng, không ghi vào hệ thống' })
  @ValidateIf(of('MEMO'))
  @IsString()
  @MaxLength(1000)
  text?: string;
}

export class SaveFinanceWebDraftDto extends FinanceWebVersionDto {
  @ApiProperty({ type: [FinanceWebDraftRowDto] })
  @IsArray()
  @ArrayMaxSize(FINANCE_WEB_DRAFT_MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => FinanceWebDraftRowDto)
  rows: FinanceWebDraftRowDto[];
}

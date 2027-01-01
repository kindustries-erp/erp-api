import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { GARAGE_PAYMENT_METHODS } from '../../rules/cashflow-catalog';
import { WEB_MEMO_MAX } from '../helpers/reconciliation-garage-web-draft.rules';

/** Số hàng tối đa đang điền trong một nháp. */
export const WEB_DRAFT_MAX_ROWS = 2000;

export class WebDraftCellsDto {
  @ApiPropertyOptional({ example: '2026-12-20' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  newDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  newAmount?: number;

  @ApiPropertyOptional({ enum: GARAGE_PAYMENT_METHODS })
  @IsOptional()
  @IsIn(GARAGE_PAYMENT_METHODS)
  newMethod?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  statementCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  invoiceCode?: string;

  @ApiPropertyOptional({
    description: 'Mã sao kê đang gắn khi đổi hoặc gỡ (`__CLEAR__`)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  statementFrom?: string;

  @ApiPropertyOptional({
    description: 'Mã hóa đơn đang gắn khi đổi hoặc gỡ (`__CLEAR__`)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  invoiceFrom?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;

  @ApiPropertyOptional({
    description: 'Ghi chú riêng của người đối soát, không vào phiếu thu chi',
  })
  @IsOptional()
  @IsString()
  @MaxLength(WEB_MEMO_MAX)
  memo?: string;
}

export class WebDraftRowDto {
  @ApiProperty({ description: 'Khóa hàng có sẵn hoặc `new:<uuid>`' })
  @IsString()
  @MaxLength(500)
  id: string;

  @ApiProperty()
  @IsString()
  @MaxLength(120)
  caseCode: string;

  @ApiProperty()
  @IsString()
  @MaxLength(50)
  category: string;

  @ApiProperty()
  @IsString()
  @MaxLength(300)
  party: string;

  @ApiProperty({ type: WebDraftCellsDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => WebDraftCellsDto)
  cells: WebDraftCellsDto;
}

export class WebSessionVersionDto {
  @ApiProperty({ description: 'Bản nháp người dùng đang xem' })
  @IsInt()
  @Min(0)
  version: number;
}

export class SaveWebDraftDto extends WebSessionVersionDto {
  @ApiProperty({ type: [WebDraftRowDto] })
  @IsArray()
  @ArrayMaxSize(WEB_DRAFT_MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => WebDraftRowDto)
  rows: WebDraftRowDto[];
}

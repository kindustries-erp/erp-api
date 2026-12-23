import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';

import {
  FINANCE_BOOK_TYPES,
  type FinanceBookType,
} from '../constants/finance-book-type.constants';

export class CreateBankAccountDto {
  @ApiProperty()
  @IsUUID()
  @IsNotEmpty()
  branchId: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  bankCode: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  bankName: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  accountNumber: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  accountName: string;

  @ApiProperty()
  @IsString()
  @IsOptional()
  currency?: string;

  @ApiProperty()
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @ApiProperty({ required: false, enum: FINANCE_BOOK_TYPES })
  @IsIn(FINANCE_BOOK_TYPES)
  @IsOptional()
  bookType?: FinanceBookType;

  @ApiProperty({ required: false })
  @IsNumber()
  @IsOptional()
  openingBalance?: number;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  periodDate?: string;

  @ApiProperty()
  @IsUUID()
  @IsNotEmpty()
  accountingAccountId: string;
}

export class UpdateBankAccountDto {
  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  bankCode?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  bankName?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  accountNumber?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  accountName?: string;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  currency?: string;

  @ApiProperty({ required: false })
  @IsBoolean()
  @IsOptional()
  isActive?: boolean;

  @ApiProperty({ required: false, enum: FINANCE_BOOK_TYPES })
  @IsIn(FINANCE_BOOK_TYPES)
  @IsOptional()
  bookType?: FinanceBookType;

  @ApiProperty({ required: false })
  @IsNumber()
  @IsOptional()
  openingBalance?: number;

  @ApiProperty({ required: false })
  @IsString()
  @IsOptional()
  periodDate?: string;

  @ApiProperty()
  @IsUUID()
  @IsNotEmpty()
  accountingAccountId: string;
}

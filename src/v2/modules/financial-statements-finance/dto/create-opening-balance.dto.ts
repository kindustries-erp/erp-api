import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { JournalEntryLineDto } from '@/v2/modules/journal-entries-finance/dto/update-journal-entry.dto';

/** Bút toán số dư đầu kỳ: ghi vào ngày chốt (trước ngày đầu kỳ cần xem), Nợ = Có. */
export class CreateOpeningBalanceDto {
  @ApiProperty({ example: '2025-12-31', description: 'Ngày chốt số dư' })
  @IsDateString()
  entryDate: string;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @ApiProperty({ type: [JournalEntryLineDto] })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => JournalEntryLineDto)
  lines: JournalEntryLineDto[];
}

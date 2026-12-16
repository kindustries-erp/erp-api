import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

/** Gán hãng bảo hiểm, NCC hoặc người nhận hoa hồng cho một dòng nợ. */
export class AssignDebtPartyDto {
  @ApiProperty({ description: 'Mã hãng / NCC / người nhận hoa hồng' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  partyCode: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  partyName?: string;

  @ApiPropertyOptional({ description: 'Đối tác trong business-partners' })
  @IsOptional()
  @IsUUID()
  partnerId?: string;
}

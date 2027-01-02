import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export class InsurancePeriodDto {
  @ApiProperty({ example: '2027-01' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'Tháng phải có dạng YYYY-MM',
  })
  period: string;

  @ApiPropertyOptional({ description: 'Trống thì lấy chi nhánh đang chọn' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class ImportC12Dto extends InsurancePeriodDto {
  @ApiPropertyOptional({ description: 'true: chỉ kiểm tra, không ghi' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  dryRun?: boolean;
}

export class SaveNoteDto extends InsurancePeriodDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  key: string;

  @ApiPropertyOptional({ description: 'Trống: xóa ghi chú' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class SaveCodeDto extends InsurancePeriodDto {
  @ApiProperty()
  @IsUUID()
  employeeId: string;

  @ApiProperty({ description: '10 chữ số; trống: xóa mã số' })
  @IsString()
  @MaxLength(20)
  code: string;
}

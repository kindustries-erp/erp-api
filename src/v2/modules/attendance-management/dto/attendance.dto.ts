import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  ATTENDANCE_CODES,
  type AttendanceCode,
} from '@/v2/core/engines/payroll';

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const MAX_CELLS = 3000;

export class AttendancePeriodDto {
  @ApiProperty({ example: '2027-01' })
  @Matches(MONTH, { message: 'Tháng phải có dạng YYYY-MM' })
  period: string;

  @ApiPropertyOptional({ description: 'Trống thì lấy chi nhánh đang chọn' })
  @IsOptional()
  @IsUUID()
  branchId?: string;
}

export class AttendanceCellDto {
  @ApiProperty()
  @IsUUID()
  employeeId: string;

  @ApiProperty({ minimum: 1, maximum: 31 })
  @IsInt()
  @Min(1)
  @Max(31)
  day: number;

  @ApiProperty({
    enum: ATTENDANCE_CODES,
    nullable: true,
    description: 'null để xóa ô',
  })
  @ValidateIf((_o, value) => value !== null)
  @IsIn(ATTENDANCE_CODES)
  code: AttendanceCode | null;

  @ApiPropertyOptional({ minimum: 0, maximum: 24 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(24)
  overtimeHours?: number;
}

export class SaveCellsDto extends AttendancePeriodDto {
  @ApiProperty({ type: [AttendanceCellDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_CELLS)
  @ValidateNested({ each: true })
  @Type(() => AttendanceCellDto)
  cells: AttendanceCellDto[];
}

export class StandardDaysDto extends AttendancePeriodDto {
  @ApiProperty({ minimum: 1, maximum: 31 })
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(1)
  @Max(31)
  standardDays: number;
}

export class ReopenSheetDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}

export class ImportAttendanceDto extends AttendancePeriodDto {
  @ApiPropertyOptional({ description: 'true: chỉ kiểm tra, không ghi' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  dryRun?: boolean;
}

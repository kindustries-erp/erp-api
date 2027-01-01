import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  OVERTIME_EXEMPTIONS,
  type OvertimeExemption,
} from '@/v2/core/engines/payroll';
import { MAX_AMOUNT } from './payroll.dto';

const Percent = (max = 100): PropertyDecorator => {
  const rules = [IsNumber({ maxDecimalPlaces: 3 }), Min(0), Max(max)];
  return (target, key) => {
    ApiProperty()(target, key);
    for (const rule of rules) rule(target, key);
  };
};
const Money = (): PropertyDecorator => {
  const rules = [IsInt(), Min(0), Max(MAX_AMOUNT)];
  return (target, key) => {
    ApiProperty()(target, key);
    for (const rule of rules) rule(target, key);
  };
};

export class EmployeeRatesDto {
  @Percent() social: number;
  @Percent() health: number;
  @Percent() unemployment: number;
}

export class EmployerRatesDto extends EmployeeRatesDto {
  @Percent() accident: number;
  @Percent() union: number;
}

export class OvertimeRatesDto {
  @Percent(1000) weekday: number;
  @Percent(1000) restDay: number;
  @Percent(1000) holiday: number;
}

export class TaxBracketDto {
  @ApiPropertyOptional({ description: 'Trống ở bậc cuối' })
  @IsOptional()
  @IsInt()
  @Min(1)
  upTo: number | null;

  @Percent() rate: number;
}

export class StatutoryRulesDto {
  @ApiProperty()
  @ValidateNested()
  @Type(() => EmployeeRatesDto)
  employee: EmployeeRatesDto;

  @ApiProperty()
  @ValidateNested()
  @Type(() => EmployerRatesDto)
  employer: EmployerRatesDto;

  @Money() socialCap: number;
  @Money() unemploymentCap: number;
  @Money() insuranceFloor: number;
  @Money() personalDeduction: number;
  @Money() dependentDeduction: number;

  @ApiProperty({ type: [TaxBracketDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => TaxBracketDto)
  brackets: TaxBracketDto[];

  @Percent() flatTaxRate: number;
  @Money() flatTaxThreshold: number;

  @ApiProperty()
  @ValidateNested()
  @Type(() => OvertimeRatesDto)
  overtimeRates: OvertimeRatesDto;

  @ApiProperty({ enum: OVERTIME_EXEMPTIONS })
  @IsIn(OVERTIME_EXEMPTIONS)
  overtimeExemption: OvertimeExemption;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(31)
  unpaidDaysNoInsurance: number;
}

export class SaveSettingDto {
  @ApiProperty({ example: '2027-02' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Tháng phải có dạng YYYY-MM' })
  effectiveFrom: string;

  @ApiProperty()
  @ValidateNested()
  @Type(() => StatutoryRulesDto)
  rules: StatutoryRulesDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string | null;
}

export class ApproveSettingDto {
  @ApiProperty({ description: 'Thời điểm sửa của bản đang xem' })
  @IsISO8601()
  updatedAt: string;
}

import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import type { DiagnosisParty } from '../helpers/diagnosis.types';

export class AskDebtDiagnosisDto {
  @ApiProperty({
    description: 'Câu hỏi có biển số xe, số phiếu dịch vụ hoặc số tiền',
    example: 'Vì sao xe 50E95703 còn nợ?',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  question: string;

  @ApiPropertyOptional({
    description: 'Phiếu đã chọn trong danh sách; có thì bỏ qua câu hỏi',
  })
  @IsOptional()
  @IsUUID()
  caseId?: string;
}

export class ConfirmBankLineDto {
  @ApiProperty({ description: 'Phiếu dịch vụ' })
  @IsUUID()
  caseId: string;

  @ApiProperty({ description: 'Dòng tiền (sao kê hoặc sổ quỹ)' })
  @IsUUID()
  managementId: string;

  @ApiProperty({ enum: ['CUSTOMER', 'INSURER'] })
  @IsIn(['CUSTOMER', 'INSURER'])
  party: DiagnosisParty;
}

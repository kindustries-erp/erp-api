import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';
import type { DiagnosisParty } from '../helpers/diagnosis.types';

export class AskDebtDiagnosisDto {
  @ApiProperty({
    description: 'Câu hỏi có biển số xe (chat chỉ nhận biển số)',
    example: 'Vì sao xe 50E95703 còn nợ?',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  question: string;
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

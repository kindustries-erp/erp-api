import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';
import type { CashflowAnswerVerdict } from '../helpers/cashflow-answer.rules';
import type { CashflowQuestionTerms } from '../helpers/cashflow-question.rules';

export class AskCashflowDto {
  @ApiProperty({
    description:
      'Câu hỏi có số tiền, ngày, mã giao dịch, số hóa đơn hoặc tên đối tác',
    example: 'Khoản 12.500.000 ngày 15/12 đã gắn hóa đơn chưa?',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  question: string;
}

/** Một dòng tiền trong danh sách để chọn. Gửi lại `voucherCode` làm câu hỏi để xem dòng đó. */
export interface CashflowAnswerChoice {
  id: string;
  voucherCode: string;
  /** Mã giao dịch hiện trên màn hình (có thể trùng); trống thì hiện `voucherCode`. */
  referenceNumber: string | null;
  sourceType: CashflowManagementSourceType;
  direction: 'IN' | 'OUT';
  /** YYYY-MM-DD theo giờ VN. */
  transDate: string;
  amount: number;
  partnerName: string | null;
}

export interface CashflowAnswerInvoice {
  invoiceId: string;
  invoiceNo: string | null;
  serialNo: string | null;
  /** Số đã cấn vào hóa đơn này; 0 khi mới gắn. */
  nettedAmount: number;
}

export interface CashflowAnswerLine extends CashflowAnswerChoice {
  accountName: string | null;
  description: string | null;
  verdict: CashflowAnswerVerdict;
  nettedAmount: number;
  unnettedAmount: number;
  invoices: CashflowAnswerInvoice[];
  /** Phiếu thu chi garage đã gắn; rỗng không có nghĩa là thiếu. */
  garageVouchers: {
    id: string;
    voucherCode: string;
    licensePlate: string | null;
  }[];
}

export type CashflowAnswer =
  | { type: 'LINE'; line: CashflowAnswerLine }
  | { type: 'CHOICES'; total: number; choices: CashflowAnswerChoice[] }
  | { type: 'NOT_FOUND'; understood: CashflowQuestionTerms };

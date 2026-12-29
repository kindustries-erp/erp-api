import { BadRequestException, ConflictException } from '@nestjs/common';
import type { CreateCashflowVoucherGarageDto } from '@/v2/modules/cashflow-garage/dto/create-cashflow-voucher-garage.dto';
import { pickVoucherQrFields } from '@/v2/modules/cashflow-garage/helpers/garage-voucher-qr.helper';
import type { CreateReceiptFromLineDto } from '../dto/create-receipt-from-line.dto';
import { AMOUNT_TOLERANCE } from './diagnosis-bank-match.rules';
import type { DiagnosisParty } from './diagnosis.types';

/** Dòng tiền vào dùng để lập phiếu thu. */
export interface ReceiptLine {
  id: string;
  code: string | null;
  sourceType: string;
  date: string;
  amount: number;
  isInternal: boolean;
}

/** Số còn nợ của một bên trên một phiếu dịch vụ. */
export interface ReceiptDebt {
  caseId: string;
  caseCode: string;
  party: DiagnosisParty;
  outstanding: number;
}

const CONTENT: Record<DiagnosisParty, string> = {
  CUSTOMER: '1. KH thanh toán',
  INSURER: '3. BH thanh toán',
};

const money = (value: number) => `${value.toLocaleString('vi-VN')} đ`;

/** Một dòng tiền chỉ lập một phiếu thu. */
export function assertLineUnused(
  line: ReceiptLine,
  vouchers: { code: string }[],
): void {
  if (!vouchers.length) return;
  throw new ConflictException(
    `Dòng sao kê ${line.code ?? line.date} đã có phiếu thu ${vouchers
      .map((v) => v.code)
      .join(', ')}. Hãy mở phiếu thu đó để kiểm tra.`,
  );
}

/**
 * Phiếu thu lập từ dòng tiền: số tiền, ngày, phương thức lấy theo dòng tiền, chỉ phần chia cho phiếu
 * dịch vụ là người dùng chọn. Chia quá số còn nợ thì chặn, vì phần vượt sẽ bị trừ sang bên còn lại.
 */
export function buildReceiptFromLine(
  line: ReceiptLine,
  debts: ReceiptDebt[],
  dto: CreateReceiptFromLineDto,
): CreateCashflowVoucherGarageDto {
  if (line.isInternal) {
    throw new BadRequestException(
      'Dòng chuyển vốn nội bộ không phải tiền của khách',
    );
  }
  for (const split of dto.caseSplits) {
    const debt = debts.find(
      (d) => d.caseId === split.caseId && d.party === dto.party,
    );
    if (!debt) {
      throw new BadRequestException('Phiếu không có phần phải thu của bên này');
    }
    if (split.amount > debt.outstanding + AMOUNT_TOLERANCE) {
      throw new BadRequestException(
        `${debt.caseCode} chỉ còn nợ ${money(Math.max(0, debt.outstanding))}`,
      );
    }
  }
  const allocated = dto.caseSplits.reduce((sum, s) => sum + s.amount, 0);
  const rest = line.amount - allocated;
  if (rest < 0) {
    throw new BadRequestException(
      `Tổng chia ${money(allocated)} vượt số tiền sao kê ${money(line.amount)}`,
    );
  }
  const note = dto.note?.trim();
  if (rest > AMOUNT_TOLERANCE && !note) {
    throw new BadRequestException(
      `Còn ${money(rest)} chưa chia cho phiếu dịch vụ nào, hãy ghi chú lý do`,
    );
  }
  return {
    voucherType: 'RECEIPT',
    status: 'PAID',
    amount: line.amount,
    transDate: line.date,
    paymentMethod: line.sourceType === 'CASH' ? 'Tiền mặt' : 'Chuyển khoản',
    paymentContent: dto.paymentContent?.trim() || CONTENT[dto.party],
    payerType: dto.party === 'INSURER' ? 'BH' : 'KH',
    partnerName: dto.partnerName.trim(),
    caseSplits: dto.caseSplits,
    ...(note ? { note } : {}),
    ...pickVoucherQrFields(dto),
  };
}

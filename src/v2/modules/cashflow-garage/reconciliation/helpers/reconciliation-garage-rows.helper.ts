import { parseImportDate, type ImportPrimitive } from '@/v2/core/engines/xlsx';

import type { VoucherDebtPartyType } from '../../helpers/voucher-debt-lines.rules';
import type { ReconciliationGarageReviewSheet } from './reconciliation-garage-review.types';
import type { ReconciliationGarageTexts } from './reconciliation-garage.types';

/** Phiếu mới đọc từ một hàng, đã đổi nhãn sang mã. */
export interface ReconciliationGarageDraft {
  voucherType: 'RECEIPT' | 'PAYMENT';
  transDate: string;
  payerType: 'KH' | 'BH' | null;
  partnerName: string | null;
  amount: number;
  paymentMethod: string;
  managementCode: string | null;
  paymentContent: string;
  status: 'PAID' | 'PENDING' | 'APPROVED' | 'EXPECTED';
  note: string | null;
  /** Khoản nợ mà phiếu trả (hàng của sheet Đối soát); thiếu thì hệ thống tự chia. */
  debtLine?: {
    debtId: string;
    partyType: VoucherDebtPartyType;
    partyKey: string;
    /** Kế toán chọn áp dòng cảnh báo vượt số còn nợ. */
    acceptOver?: boolean;
  };
}

/** Dòng của file Excel cũ, lưu trong lô để dựng lại file kết quả. */
export interface ReconciliationGarageUploadedRow {
  rowNumber: number;
  /** null: dòng người dùng thêm ở vùng trống cuối file. */
  key: number | null;
  caseId: string;
  /** Có: dòng phiếu tải từ hệ thống. */
  voucherId: string | null;
  texts: ReconciliationGarageTexts;
  /** Chỉ dòng mới (không có `voucherId`). */
  draft: ReconciliationGarageDraft | null;
}

export interface ReconciliationGarageRowError {
  rowNumber: number;
  message: string;
  /** Cách sửa, hiện trong drawer xem trước. */
  hint?: string | null;
  /** Sheet sinh lỗi; mặc định sheet Đối chiếu. */
  sheet?: ReconciliationGarageReviewSheet;
}

/** Ngày trong ô → YYYY-MM-DD theo giờ Việt Nam. */
export function toVnDay(value: ImportPrimitive): string | null {
  const date = parseImportDate(value);
  if (!date) return null;
  return new Date(date.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

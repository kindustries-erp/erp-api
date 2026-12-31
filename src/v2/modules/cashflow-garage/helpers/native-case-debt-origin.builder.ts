import { toMoney, type UpsertDebtOriginCommand } from '@/v2/core/flows/debts';
import type { CaseGarage } from '@/v2/modules/cases-garage/entities/case-garage.entity';
import {
  CaseOrigin,
  CaseStatus,
} from '@/v2/modules/cases-garage/entities/case-garage.enums';

import { isInternalPaymentApplied } from '@/v2/modules/cases-garage/rules/internal-payment.rules';
import { INSURER_UNKNOWN_CODE } from './garage-debt-origin.builder';
import { GARAGE_DEBT_BASELINE_DATE } from './garage-debt-sql.helper';

/** Cột của phiếu dịch vụ V2 mà builder cần (đọc từ `cases_garage`). */
export type NativeCaseDebtSource = Pick<
  CaseGarage,
  | 'id'
  | 'origin'
  | 'status'
  | 'completedAt'
  | 'isDeleted'
  | 'externalDeletedAt'
  | 'excludeFromDebt'
  | 'excludeFromReports'
  | 'branchId'
  | 'licensePlate'
  | 'customerCode'
  | 'customerName'
  | 'customerReceivableAmount'
  | 'insurerReceivableAmount'
  | 'kgaraCommissionAmount'
> &
  Partial<Pick<CaseGarage, 'quoteDetail'>>;

const VN_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
});

/** Ngày (YYYY-MM-DD) theo giờ Việt Nam, để mốc tính nợ khớp ngày người dùng bấm Hoàn thành. */
export function vnDateOnly(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  const date = d instanceof Date ? d : new Date(d);
  return Number.isNaN(date.getTime()) ? null : VN_DATE.format(date);
}

/** Phiếu V2 có phát sinh nợ phải thu không (chưa xét số tiền). */
export function isNativeCaseReceivable(c: NativeCaseDebtSource): boolean {
  if (c.origin !== CaseOrigin.NATIVE || c.status !== CaseStatus.COMPLETED) {
    return false;
  }
  if (c.isDeleted || c.externalDeletedAt) return false;
  if (c.excludeFromDebt || c.excludeFromReports) return false;
  const due = vnDateOnly(c.completedAt);
  return !!due && due >= GARAGE_DEBT_BASELINE_DATE;
}

/**
 * Nợ gốc phải thu của một phiếu dịch vụ V2 (`origin = NATIVE`), cùng quy tắc với phiếu KGara:
 * - INSURER = phần bảo hiểm trả của báo giá (chỉ khi > 0);
 * - CUSTOMER = phần khách trả, không âm. Phiếu cũ chưa lưu lại theo cách Nội bộ thanh toán thì trừ thêm HH chung ở
 *   đây; phiếu đã lưu lại thì phần khách trả đã trừ sẵn.
 * Không có báo giá (`customerReceivableAmount` rỗng) thì không phát sinh nợ. Phải trả chưa làm ở đây.
 * Không đủ điều kiện trả mảng rỗng; người gọi void các dòng đang có mà không còn trong kết quả.
 */
export function buildNativeCaseDebtOrigins(
  c: NativeCaseDebtSource,
): UpsertDebtOriginCommand[] {
  if (!isNativeCaseReceivable(c)) return [];
  if (c.customerReceivableAmount == null) return [];
  const common = {
    branchExternalId: null,
    branchId: c.branchId ?? null,
    sourceType: 'CASE',
    sourceId: c.id,
    caseId: c.id,
    licensePlate: c.licensePlate?.trim() || null,
    dueBaseDate: vnDateOnly(c.completedAt),
    direction: 'RECEIVABLE' as const,
    origin: 'SYNC',
  };
  const customer = toMoney(c.customerReceivableAmount);
  const insurer = Math.max(0, toMoney(c.insurerReceivableAmount));
  const total = toMoney(customer + insurer);
  const pendingGeneral = isInternalPaymentApplied(c.quoteDetail)
    ? 0
    : toMoney(c.kgaraCommissionAmount);
  const out: UpsertDebtOriginCommand[] = [];
  if (insurer > 0) {
    out.push({
      ...common,
      partyType: 'INSURER',
      partyCode: INSURER_UNKNOWN_CODE,
      partyName: null,
      originalAmount: Math.min(insurer, total),
    });
  }
  out.push({
    ...common,
    partyType: 'CUSTOMER',
    partyCode: c.customerCode?.trim() ?? '',
    partyName: c.customerName ?? null,
    originalAmount: Math.max(0, toMoney(customer - pendingGeneral)),
  });
  return out;
}

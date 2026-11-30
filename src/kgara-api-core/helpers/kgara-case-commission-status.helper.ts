/**
 * Hoa hồng KGara của MỘT vụ việc theo từng loại: số trên phiếu, đã trả, còn lại. Form phiếu chi
 * dùng để cảnh báo chi vượt. Số trên phiếu không xét tình trạng hoàn thành (được chi trước), giống
 * `assertGarageCommissionCase`; HH chung có số ở đây dù đứng ngoài công nợ phải trả.
 */
import {
  COMMISSION_KINDS,
  COMMISSION_VOUCHER_CONTENTS,
  CommissionCaseLike,
  CommissionKind,
  CommissionSettlementLike,
  CommissionVoucherLike,
  readKgaraCommissionAmounts,
  sumCommissionSettlements,
  sumPaidCommissionVouchers,
} from '../utils/kgara-commission.util';
import type { SqlRunner } from './kgara-case-paid.helper';

export interface CaseCommissionStatus {
  kind: CommissionKind;
  voucherContent: string;
  amount: number;
  /** Phiếu chi đúng loại đã chi và khoản ghi nhận từ dữ liệu cũ; có thể lớn hơn `amount`. */
  paid: number;
  remaining: number;
}

const PAID_VOUCHERS_SQL = `SELECT "voucher_type" AS "voucherType", "payment_status" AS "paymentStatus", "payment_content" AS "paymentContent", "amount" FROM "kgara_cashflow_vouchers" WHERE "case_id" = $1 AND "voucher_type" = 'PAYMENT' AND "payment_status" = 'PAID' AND "payment_content" = ANY($2)`;

const SETTLEMENTS_SQL = `SELECT "commission_type" AS "commissionType", "method", "amount" FROM "commission_settlements_garage" WHERE "case_id" = $1 AND "is_deleted" = false`;

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Chỉ trả loại phiếu có hoa hồng; phiếu không có loại nào thì không truy vấn. */
export async function loadCaseCommissionStatus(
  runner: SqlRunner,
  kase: CommissionCaseLike & { id: string },
): Promise<CaseCommissionStatus[]> {
  const amounts = readKgaraCommissionAmounts(kase);
  const kinds = COMMISSION_KINDS.filter((kind) => amounts[kind] > 0);
  if (!kinds.length) return [];

  const vouchers = sumPaidCommissionVouchers(
    (await runner.query(PAID_VOUCHERS_SQL, [
      kase.id,
      Object.values(COMMISSION_VOUCHER_CONTENTS),
    ])) as CommissionVoucherLike[],
  );
  const settled = sumCommissionSettlements(
    (await runner.query(SETTLEMENTS_SQL, [
      kase.id,
    ])) as CommissionSettlementLike[],
  );

  return kinds.map((kind) => {
    const paid = round2(
      vouchers[kind] + settled.withinPaid[kind] + settled.outside[kind],
    );
    return {
      kind,
      voucherContent: COMMISSION_VOUCHER_CONTENTS[kind],
      amount: amounts[kind],
      paid,
      remaining: Math.max(0, round2(amounts[kind] - paid)),
    };
  });
}

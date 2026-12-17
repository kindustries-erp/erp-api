/**
 * Cảnh báo phiếu thu chi nghi nhập sai, TÍNH LÚC ĐỌC từ `cashflow_vouchers_garage` (không lưu, không sửa dữ liệu).
 * Hàm thuần. Bản SQL để lọc, đếm nằm ở `helpers/case-voucher-warning.sql.ts`; sửa một bên phải sửa bên kia.
 *
 * Phiếu đầu vào đã bỏ phiếu xóa mềm. "Thu chi thực" = trạng thái khác dự thu (`EXPECTED`) và hủy (`CANCELLED`).
 */
import { CaseStatus } from '../entities/case-garage.enums';
import { differs, MONEY_TOLERANCE, toAmount } from './case-money.rules';

export enum CaseVoucherWarning {
  /** Từ 2 phiếu thực cùng loại, cùng số tiền, cùng ngày. */
  SUSPECT_VOUCHER_DUPLICATE = 'SUSPECT_VOUCHER_DUPLICATE',
  /** Phiếu chi thực bằng đúng tổng phải thu: nghi nhập nhầm số. */
  SUSPECT_VOUCHER_PAYMENT_EQUALS_RECEIVABLE = 'SUSPECT_VOUCHER_PAYMENT_EQUALS_RECEIVABLE',
  /** Tổng phiếu thu thực vượt tổng phải thu. */
  SUSPECT_VOUCHER_RECEIPT_OVER = 'SUSPECT_VOUCHER_RECEIPT_OVER',
  /** Phiếu DV đã hủy còn phiếu thu chi chưa hủy. */
  SUSPECT_VOUCHER_ON_CANCELLED_CASE = 'SUSPECT_VOUCHER_ON_CANCELLED_CASE',
}

export interface CaseVoucherRow {
  id: string;
  voucherType: string;
  status: string;
  amount: unknown;
  /** `YYYY-MM-DD` (cột `date`, đã là ngày theo giờ VN). */
  transDate: string;
}

export interface CaseVoucherCase {
  status: CaseStatus;
  totalWithTax: number | string | null;
}

export interface CaseVoucherWarnings {
  /** Mã cảnh báo của phiếu DV, theo thứ tự khai báo enum. */
  caseWarnings: CaseVoucherWarning[];
  /** Mã cảnh báo của từng phiếu thu chi (chỉ phiếu có cảnh báo). */
  byVoucher: Map<string, CaseVoucherWarning[]>;
}

const NOT_REAL = new Set(['EXPECTED', 'CANCELLED']);
const isReal = (v: CaseVoucherRow) => !NOT_REAL.has(v.status);
const amountOf = (v: CaseVoucherRow) => toAmount(v.amount) ?? 0;

/** Nhóm phiếu thực trùng loại, số tiền, ngày; trả các phiếu thuộc nhóm có từ 2 phiếu. */
function duplicates(real: readonly CaseVoucherRow[]): CaseVoucherRow[] {
  const groups = new Map<string, CaseVoucherRow[]>();
  for (const v of real) {
    const key = `${v.voucherType}|${amountOf(v).toFixed(2)}|${v.transDate}`;
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  return [...groups.values()].filter((g) => g.length >= 2).flat();
}

export function resolveVoucherWarnings(
  c: CaseVoucherCase,
  vouchers: readonly CaseVoucherRow[],
): CaseVoucherWarnings {
  const total = toAmount(c.totalWithTax) ?? 0;
  const real = vouchers.filter(isReal);
  const receipts = real.filter((v) => v.voucherType === 'RECEIPT');
  const hits = new Map<CaseVoucherWarning, readonly CaseVoucherRow[]>([
    [CaseVoucherWarning.SUSPECT_VOUCHER_DUPLICATE, duplicates(real)],
    [
      CaseVoucherWarning.SUSPECT_VOUCHER_PAYMENT_EQUALS_RECEIVABLE,
      total > 0
        ? real.filter(
            (v) =>
              v.voucherType === 'PAYMENT' &&
              amountOf(v) > 0 &&
              !differs(amountOf(v), total),
          )
        : [],
    ],
    [
      CaseVoucherWarning.SUSPECT_VOUCHER_RECEIPT_OVER,
      receipts.reduce((s, v) => s + amountOf(v), 0) - total > MONEY_TOLERANCE
        ? receipts
        : [],
    ],
    [
      CaseVoucherWarning.SUSPECT_VOUCHER_ON_CANCELLED_CASE,
      c.status === CaseStatus.CANCELLED
        ? vouchers.filter((v) => v.status !== 'CANCELLED')
        : [],
    ],
  ]);
  const caseWarnings: CaseVoucherWarning[] = [];
  const byVoucher = new Map<string, CaseVoucherWarning[]>();
  for (const [code, rows] of hits) {
    if (!rows.length) continue;
    caseWarnings.push(code);
    for (const v of rows)
      byVoucher.set(v.id, [...(byVoucher.get(v.id) ?? []), code]);
  }
  return { caseWarnings, byVoucher };
}

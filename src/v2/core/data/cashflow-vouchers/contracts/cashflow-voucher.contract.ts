import type { EntityManager } from 'typeorm';
import type {
  CashflowVoucherStatus,
  CashflowVoucherType,
} from '../entities/base-cashflow-voucher.entity';

/**
 * Dữ liệu tạo phiếu thu chi đa ngành (đã validate ở DTO của module con).
 * Module con mở rộng interface này cho trường riêng (ví dụ garage: vụ việc, biển số, bên trả).
 */
export interface CreateCashflowVoucherInput {
  /** Chi nhánh ERP chính; nếu bỏ trống mà có `branchIds` thì lấy phần tử đầu. */
  branchId?: string | null;
  /** Mọi chi nhánh ERP của phiếu; lõi luôn gộp `branchId` vào đây. */
  branchIds?: string[] | null;
  voucherType: CashflowVoucherType;
  transDate: string;
  /** Dương. */
  amount: number;
  /** Bỏ trống thì sinh mã tự động. */
  voucherCode?: string | null;
  status?: CashflowVoucherStatus;
  paymentMethod?: string | null;
  partnerId?: string | null;
  partnerName?: string | null;
  note?: string | null;
  source?: string;
  createdBy?: string | null;
}

/** Trường không sửa được sau khi tạo (chi nhánh đổi qua lệnh riêng của module con). */
export type CashflowVoucherImmutableKey =
  | 'branchId'
  | 'branchIds'
  | 'voucherType'
  | 'voucherCode'
  | 'source'
  | 'createdBy';

/** Trường được sửa; module con truyền kiểu create của mình để có cả trường riêng. */
export type UpdateCashflowVoucherInput<
  TCreate extends CreateCashflowVoucherInput = CreateCashflowVoucherInput,
> = Partial<Omit<TCreate, CashflowVoucherImmutableKey>>;

/** Cổng sinh mã phiếu; module con cài theo quy tắc mã của mình (ví dụ PT-GARA-yymmdd-xxx). */
export interface CashflowVoucherCodePort {
  /** Đọc bằng `manager` của transaction; gọi sau khi đã khóa dãy số. */
  next(
    manager: EntityManager,
    voucherType: CashflowVoucherType,
    transDate: string,
    isTaken: (code: string) => Promise<boolean>,
  ): Promise<string>;
}

/** Luồng trạng thái hợp lệ: nháp -> duyệt -> đã thu chi -> hủy; phiếu hủy là cuối. */
export const CASHFLOW_VOUCHER_TRANSITIONS: Record<
  CashflowVoucherStatus,
  CashflowVoucherStatus[]
> = {
  EXPECTED: ['PENDING', 'APPROVED', 'PAID', 'CANCELLED'],
  PENDING: ['APPROVED', 'PAID', 'CANCELLED'],
  APPROVED: ['PAID', 'CANCELLED'],
  PAID: ['CANCELLED'],
  CANCELLED: [],
};

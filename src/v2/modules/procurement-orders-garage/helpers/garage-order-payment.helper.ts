import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/** Sai số tiền khi so tổng đã chi với tổng đơn. */
const EPS = 0.005;
/** Đơn đã phát hành (kể cả đã đóng) mới lập được phiếu chi. */
const PAYABLE_ORDER_STATUSES = ['ISSUED', 'CLOSED'];

export const GARAGE_ORDER_PAYMENT_STATUS = {
  UNPAID: 'UNPAID',
  PARTIAL: 'PARTIAL',
  PAID: 'PAID',
} as const;

export interface GarageOrderPaymentVoucher {
  id: string;
  voucherCode: string;
  transDate: string;
  amount: number;
  status: string;
  paymentMethod: string | null;
}

export interface GarageOrderPaymentSummary {
  orderId: string;
  orderNo: string;
  supplierName: string | null;
  branchId: string | null;
  status: string;
  totalAmount: number;
  /** Tổng các phiếu chi đã chi (`PAID`). */
  paidAmount: number;
  /** Tổng các phiếu chi còn hiệu lực (mọi trạng thái trừ đã hủy). */
  committedAmount: number;
  /** Còn lập được phiếu chi: tổng đơn trừ các phiếu còn hiệu lực. */
  remainingAmount: number;
  vouchers: GarageOrderPaymentVoucher[];
}

interface OrderRow {
  id: string;
  order_no: string;
  supplier_name: string | null;
  branch_id: string | null;
  status: string;
  total_amount: string;
}

interface VoucherRow {
  id: string;
  voucher_code: string;
  trans_date: string;
  amount: string;
  status: string;
  payment_method: string | null;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function garageOrderPaymentStatusOf(
  totalAmount: number,
  paidAmount: number,
): string {
  if (!(paidAmount > EPS)) return GARAGE_ORDER_PAYMENT_STATUS.UNPAID;
  return paidAmount + EPS >= totalAmount
    ? GARAGE_ORDER_PAYMENT_STATUS.PAID
    : GARAGE_ORDER_PAYMENT_STATUS.PARTIAL;
}

/**
 * Đơn mua và các phiếu chi Garage đang gắn với nó. `lock`: khóa đơn trong transaction ghi phiếu
 * để hai phiếu chi lập cùng lúc không cùng vượt số còn phải trả.
 */
export async function readGarageOrderPayments(
  manager: EntityManager,
  orderId: string,
  options: { lock?: boolean } = {},
): Promise<GarageOrderPaymentSummary> {
  const [order] = (await manager.query(
    `SELECT id, order_no, supplier_name, branch_id, status, total_amount
       FROM proc_orders_garage
      WHERE id = $1 AND is_deleted = false${options.lock ? ' FOR UPDATE' : ''}`,
    [orderId],
  )) as OrderRow[];
  if (!order) throw new NotFoundException('Không tìm thấy đơn mua');
  const rows = (await manager.query(
    `SELECT id, voucher_code, trans_date::text AS trans_date, amount, status, payment_method
       FROM cashflow_vouchers_garage
      WHERE procurement_order_id = $1 AND is_deleted = false
        AND voucher_type = 'PAYMENT' AND status <> 'CANCELLED'
      ORDER BY trans_date, created_at`,
    [orderId],
  )) as VoucherRow[];
  const vouchers = rows.map((r) => ({
    id: r.id,
    voucherCode: r.voucher_code,
    transDate: r.trans_date,
    amount: Number(r.amount),
    status: r.status,
    paymentMethod: r.payment_method,
  }));
  const sum = (list: GarageOrderPaymentVoucher[]) =>
    round2(list.reduce((total, v) => total + v.amount, 0));
  const totalAmount = Number(order.total_amount);
  const committedAmount = sum(vouchers);
  return {
    orderId: order.id,
    orderNo: order.order_no,
    supplierName: order.supplier_name,
    branchId: order.branch_id,
    status: order.status,
    totalAmount,
    paidAmount: sum(vouchers.filter((v) => v.status === 'PAID')),
    committedAmount,
    remainingAmount: round2(Math.max(0, totalAmount - committedAmount)),
    vouchers,
  };
}

/**
 * Kiểm một phiếu chi sắp ghi cho đơn mua: đơn đã phát hành và số tiền không vượt phần còn lại
 * (không tính chính phiếu đang sửa). Trả đơn để điền nhà cung cấp, chi nhánh.
 */
export async function assertGarageOrderPayable(
  manager: EntityManager,
  orderId: string,
  amount: number,
  excludeVoucherId?: string,
): Promise<GarageOrderPaymentSummary> {
  const summary = await readGarageOrderPayments(manager, orderId, {
    lock: true,
  });
  if (!PAYABLE_ORDER_STATUSES.includes(summary.status)) {
    throw new ConflictException('Chỉ lập phiếu chi cho đơn mua đã phát hành');
  }
  const others = summary.vouchers
    .filter((v) => v.id !== excludeVoucherId)
    .reduce((total, v) => total + v.amount, 0);
  const remaining = round2(summary.totalAmount - others);
  if (amount > remaining + EPS) {
    throw new BadRequestException(
      `Số tiền vượt phần còn phải trả của đơn mua ${summary.orderNo} (còn ${remaining.toLocaleString('vi-VN')})`,
    );
  }
  return summary;
}

/** Tính lại trạng thái thanh toán của đơn theo các phiếu chi đã chi. Gọi trong transaction của phiếu. */
export async function syncGarageOrderPaymentStatus(
  manager: EntityManager,
  orderId: string | null | undefined,
): Promise<void> {
  if (!orderId) return;
  const summary = await readGarageOrderPayments(manager, orderId, {
    lock: true,
  });
  await manager.query(
    `UPDATE proc_orders_garage SET payment_status = $2, updated_at = now()
      WHERE id = $1 AND payment_status IS DISTINCT FROM $2`,
    [
      orderId,
      garageOrderPaymentStatusOf(summary.totalAmount, summary.paidAmount),
    ],
  );
}

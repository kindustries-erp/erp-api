import { Column, Index } from 'typeorm';
import { CoreSoftDeletableEntity } from '../../../platform/base/entities/core-soft-deletable.entity';

/** Loại phiếu: thu hoặc chi. */
export type CashflowVoucherType = 'RECEIPT' | 'PAYMENT';

/**
 * Trạng thái phiếu: dự thu/dự chi chưa phát sinh tiền (EXPECTED, PENDING), đã duyệt (APPROVED, có ở V1),
 * đã thu chi (PAID), hủy (CANCELLED).
 * Hủy là trạng thái, không xóa cứng (xem chính sách xóa mềm).
 */
export type CashflowVoucherStatus =
  | 'EXPECTED'
  | 'PENDING'
  | 'APPROVED'
  | 'PAID'
  | 'CANCELLED';

/**
 * Entity nền cho phiếu thu chi đa ngành. KHÔNG gắn @Entity(): module con đặt tên bảng
 * và khai báo cột riêng (ví dụ garage: vụ việc, biển số, `pnl_*`; dòng tiền: tài khoản NH, sổ quỹ).
 */
export abstract class BaseCashflowVoucherEntity extends CoreSoftDeletableEntity {
  /** Chi nhánh ERP chính (không bắt buộc) = phần tử đầu của `branchIds`. */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  /** Mọi chi nhánh ERP của phiếu; lọc đa chi nhánh dùng cột này. */
  @Column({
    type: 'uuid',
    array: true,
    name: 'branch_ids',
    default: () => "'{}'",
  })
  branchIds: string[];

  @Index({ unique: true })
  @Column({ type: 'varchar', length: 50, name: 'voucher_code' })
  voucherCode: string;

  @Index()
  @Column({ type: 'varchar', length: 20, name: 'voucher_type' })
  voucherType: CashflowVoucherType;

  @Index()
  @Column({ type: 'varchar', length: 30, default: 'PENDING' })
  status: CashflowVoucherStatus;

  @Index()
  @Column({ type: 'date', name: 'trans_date' })
  transDate: string;

  @Column({ type: 'numeric', precision: 18, scale: 2, default: 0 })
  amount: string;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'payment_method',
    nullable: true,
  })
  paymentMethod?: string | null;

  /** Đối tác chuẩn V2 (`business_partners_management`, module business-partners-management), FK ON DELETE SET NULL. */
  @Index()
  @Column({ type: 'uuid', name: 'partner_id', nullable: true })
  partnerId?: string | null;

  @Column({
    type: 'varchar',
    length: 255,
    name: 'partner_name',
    nullable: true,
  })
  partnerName?: string | null;

  @Column({ type: 'text', nullable: true })
  note?: string | null;

  /** MANUAL (nhập ở v2), IMPORT, hoặc LEGACY (backfill từ bảng cũ). */
  @Column({ type: 'varchar', length: 20, default: 'MANUAL' })
  source: string;

  @Column({ type: 'varchar', length: 255, name: 'created_by', nullable: true })
  createdBy?: string | null;
}

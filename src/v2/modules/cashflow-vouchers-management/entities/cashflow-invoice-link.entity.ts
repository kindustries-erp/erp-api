import { Column, Entity, Index } from 'typeorm';

import { CoreSoftDeletableEntity } from '@/v2/core/base-core/entities/core-soft-deletable.entity';

/** Nguồn tạo link: người dùng chọn tay, chấp nhận gợi ý, hoặc script. */
export type CashflowInvoiceLinkSource = 'MANUAL' | 'SUGGESTION' | 'SCRIPT';

/**
 * Liên kết dòng tiền (sao kê/sổ quỹ v2) ↔ hóa đơn, CHỈ để tra cứu: không cấn trừ, không trừ công nợ,
 * không sinh bút toán. Cấn trừ V1 vẫn ở `erp_invoice_voucher_netoff` (đọc union khi hiển thị).
 * Một cặp (dòng tiền, hóa đơn) chỉ có một link còn hiệu lực (partial unique khi `is_deleted = false`).
 */
@Entity('cashflow_invoice_links')
export class CashflowInvoiceLink extends CoreSoftDeletableEntity {
  @Index()
  @Column({ type: 'uuid', name: 'cashflow_voucher_id' })
  cashflowVoucherId: string;

  @Index()
  @Column({ type: 'uuid', name: 'invoice_id' })
  invoiceId: string;

  @Column({
    type: 'varchar',
    length: 20,
    name: 'link_source',
    default: 'MANUAL',
  })
  linkSource: CashflowInvoiceLinkSource;

  @Column({ type: 'text', nullable: true })
  note?: string | null;

  @Column({ type: 'varchar', length: 255, name: 'created_by', nullable: true })
  createdBy?: string | null;
}

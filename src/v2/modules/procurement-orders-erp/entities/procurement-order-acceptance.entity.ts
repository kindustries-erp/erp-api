import { Column, Entity } from 'typeorm';
import { BaseProcurementOrderAcceptanceEntity } from '@/v2/core/data/procurement-orders/entities/base-procurement-order-acceptance.entity';

@Entity('proc_order_acceptances_erp')
export class ProcurementOrderAcceptance extends BaseProcurementOrderAcceptanceEntity {
  /** Lúc nhận: chờ hóa đơn (treo 335) hoặc không có hóa đơn (ghi 331 sổ không hóa đơn). */
  @Column({
    type: 'varchar',
    length: 8,
    name: 'invoice_status',
    default: 'PENDING',
  })
  invoiceStatus: 'PENDING' | 'NONE';

  /** Giá gốc ghi tăng của lần nhận tài sản, gồm phần chi phí kèm theo; null với dòng dịch vụ. */
  @Column({
    type: 'numeric',
    precision: 18,
    scale: 2,
    name: 'amount',
    nullable: true,
  })
  amount: string | null;
}

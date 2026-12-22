import { Column, Entity, Index } from 'typeorm';
import { BaseProcurementOrderLineEntity } from '@/v2/core/data/procurement-orders/entities/base-procurement-order-line.entity';

@Entity('proc_order_lines_erp')
export class ProcurementOrderLine extends BaseProcurementOrderLineEntity {
  @Index()
  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string;
}

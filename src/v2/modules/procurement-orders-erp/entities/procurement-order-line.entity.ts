import { Column, Entity, Index } from 'typeorm';
import { BaseProcurementOrderLineEntity } from '@/v2/core/data/procurement-orders/entities/base-procurement-order-line.entity';

@Entity('proc_order_lines_erp')
export class ProcurementOrderLine extends BaseProcurementOrderLineEntity {
  @Index()
  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string;

  /** Chỉ dòng `ASSET`: tài sản cố định hay công cụ dụng cụ, quyết định TK ghi tăng 211 hoặc 242. */
  @Column({ type: 'varchar', length: 16, name: 'asset_class', nullable: true })
  assetClass: 'FIXED_ASSET' | 'TOOL' | null;

  @Column({ type: 'uuid', name: 'asset_category_id', nullable: true })
  assetCategoryId: string | null;
}

import { Column, Entity, Index } from 'typeorm';
import { BasePurchaseRequestLineEntity } from '@/v2/core/data/procurement-requests/entities/base-purchase-request-line.entity';

@Entity('proc_request_lines_erp')
export class ProcurementRequestLine extends BasePurchaseRequestLineEntity {
  @Index()
  @Column({ type: 'uuid', name: 'request_id' })
  requestId: string;
}

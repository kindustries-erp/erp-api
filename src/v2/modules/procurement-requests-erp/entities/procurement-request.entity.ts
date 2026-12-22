import { Entity } from 'typeorm';
import { BasePurchaseRequestEntity } from '@/v2/core/data/procurement-requests/entities/base-purchase-request.entity';

@Entity('proc_requests_erp')
export class ProcurementRequest extends BasePurchaseRequestEntity {}

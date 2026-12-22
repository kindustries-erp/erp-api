import { Entity } from 'typeorm';
import { BaseProcurementOrderEntity } from '@/v2/core/data/procurement-orders/entities/base-procurement-order.entity';

@Entity('proc_orders_erp')
export class ProcurementOrder extends BaseProcurementOrderEntity {}

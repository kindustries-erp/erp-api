import { Entity } from 'typeorm';
import { BaseProcurementOrderAcceptanceEntity } from '@/v2/core/data/procurement-orders/entities/base-procurement-order-acceptance.entity';

@Entity('proc_order_acceptances_garage')
export class GarageProcurementOrderAcceptance extends BaseProcurementOrderAcceptanceEntity {}

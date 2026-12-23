import { Entity } from 'typeorm';
import { BaseEinvoiceDraftEntity } from '@/v2/core/engines/sinvoice';

/** Hóa đơn nháp Viettel SInvoice của mọi loại chứng từ (phiếu garage, nhập tay). */
@Entity('einvoice_drafts_finance')
export class EinvoiceDraftFinance extends BaseEinvoiceDraftEntity {}

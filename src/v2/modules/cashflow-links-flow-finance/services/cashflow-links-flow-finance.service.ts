import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  AbstractCashflowLinksFlowService,
  type CashflowLinkMeta,
  type CashflowLinkPair,
  type CashflowLinkResult,
  type CashflowLinksFlowEvent,
  type CashflowLinksFlowEventPort,
} from '@/v2/core/flows/cashflow-links';

import { CashflowInvoiceLinkStoreAdapter } from '../adapters/cashflow-invoice-link-store.adapter';
import { FinanceInvoiceLinkAdapter } from '../adapters/finance-invoice-link.adapter';
import { ManagementVoucherLinkAdapter } from '@/v2/modules/cashflow-vouchers-management/adapters/management-voucher-link.adapter';

/** Sự kiện link chỉ ghi nhật ký (audit): link-only không kéo theo công nợ hay bút toán. */
export class CashflowLinkAuditEvents implements CashflowLinksFlowEventPort {
  private readonly logger = new Logger('CashflowLinkAudit');

  publish(event: CashflowLinksFlowEvent): Promise<void> {
    this.logger.log(
      `${event.type} ${event.documentId} -> ${String(event.payload?.targetType)} ${String(
        event.payload?.targetId,
      )} bởi ${event.actorId ?? 'unknown'}`,
    );
    return Promise.resolve();
  }
}

/**
 * Orchestrator link dòng tiền V2 ↔ hóa đơn (link-only): chỉ ghi `cashflow_invoice_links`.
 * KHÔNG ghi sổ cấn trừ, không trừ công nợ hóa đơn, không sinh bút toán.
 * Link được cả hai chiều thu/chi; chỉ chặn hóa đơn bị thay thế (4) hoặc bị hủy (6).
 */
@Injectable()
export class CashflowLinksFlowFinanceService extends AbstractCashflowLinksFlowService {
  protected readonly events: CashflowLinksFlowEventPort =
    new CashflowLinkAuditEvents();

  constructor(
    protected readonly dataSource: DataSource,
    protected readonly vouchers: ManagementVoucherLinkAdapter,
    protected readonly targets: FinanceInvoiceLinkAdapter,
    protected readonly store: CashflowInvoiceLinkStoreAdapter,
  ) {
    super();
  }

  /** Một dòng tiền ↔ nhiều hóa đơn. */
  linkInvoicesToVoucher(
    voucherId: string,
    invoiceIds: string[],
    meta: CashflowLinkMeta,
  ): Promise<CashflowLinkResult> {
    return this.linkPairs(
      invoiceIds.map((targetId) => ({ voucherId, targetId })),
      meta,
    );
  }

  /** Một hóa đơn ↔ nhiều dòng tiền. */
  linkVouchersToInvoice(
    invoiceId: string,
    voucherIds: string[],
    meta: CashflowLinkMeta,
  ): Promise<CashflowLinkResult> {
    return this.linkPairs(
      voucherIds.map((voucherId) => ({ voucherId, targetId: invoiceId })),
      meta,
    );
  }

  unlink(
    voucherId: string,
    invoiceId: string,
    meta: CashflowLinkMeta,
  ): Promise<CashflowLinkPair> {
    return this.unlinkPair({ voucherId, targetId: invoiceId }, meta);
  }
}

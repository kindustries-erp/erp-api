import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';

import type { FlowCommandMeta } from '@/v2/core/flows/base';
import {
  AbstractCashflowLinksFlowService,
  type CashflowLinkOptions,
  type CashflowLinksFlowEvent,
  type CashflowLinksFlowEventPort,
} from '@/v2/core/flows/cashflow-links';
import { FlowIdempotencyStore } from '@/v2/core/platform/flow-idempotency';

import { CashflowInvoiceLinkStoreAdapter } from '../adapters/cashflow-invoice-link-store.adapter';
import { FinanceInvoiceLinkAdapter } from '../adapters/finance-invoice-link.adapter';
import { ManagementVoucherLinkAdapter } from '@/v2/modules/cashflow-vouchers-management/adapters/management-voucher-link.adapter';

/** Sự kiện link chỉ ghi nhật ký (audit): link-only không kéo theo công nợ hay bút toán. */
export class CashflowLinkAuditEvents implements CashflowLinksFlowEventPort {
  private readonly logger = new Logger('CashflowLinkAudit');

  publish(events: CashflowLinksFlowEvent[]): Promise<void> {
    for (const { type, documentId, payload, actorId } of events) {
      this.logger.log(
        `${type} ${documentId} -> ${String(payload?.targetType)} ${String(
          payload?.targetId,
        )} bởi ${actorId ?? 'unknown'}`,
      );
    }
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
    protected readonly idempotency: FlowIdempotencyStore,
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
    meta: FlowCommandMeta,
    options: CashflowLinkOptions,
  ) {
    return this.linkPairs(
      invoiceIds.map((targetId) => ({ voucherId, targetId })),
      meta,
      options,
    );
  }

  /** Một hóa đơn ↔ nhiều dòng tiền. */
  linkVouchersToInvoice(
    invoiceId: string,
    voucherIds: string[],
    meta: FlowCommandMeta,
    options: CashflowLinkOptions,
  ) {
    return this.linkPairs(
      voucherIds.map((voucherId) => ({ voucherId, targetId: invoiceId })),
      meta,
      options,
    );
  }

  unlink(
    voucherId: string,
    invoiceId: string,
    meta: FlowCommandMeta,
    options: CashflowLinkOptions,
  ) {
    return this.unlinkPair({ voucherId, targetId: invoiceId }, meta, options);
  }
}

import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type {
  JournalSourceType,
  PostingSource,
  PostingSourcePort,
  PostingSyncRange,
} from '@/v2/core/flows/posting';
import { AssetDepreciationPostingAdapter } from './stock/asset-depreciation-posting.adapter';
import { AssetMovementPostingAdapter } from './stock/asset-movement-posting.adapter';
import { AssetReceiptPostingAdapter } from './stock/asset-receipt-posting.adapter';
import { GarageOrderPaymentPostingAdapter } from './stock/garage-order-payment-posting.adapter';
import { GoodsReceiptPostingAdapter } from './stock/goods-receipt-posting.adapter';
import { PayrollRunPostingAdapter } from './stock/payroll-run-posting.adapter';
import { ProcurementAcceptancePostingAdapter } from './stock/procurement-acceptance-posting.adapter';
import { ServiceCasePostingAdapter } from './stock/service-case-posting.adapter';
import { ReceiptNoInvoicePostingAdapter } from './stock/receipt-no-invoice-posting.adapter';
import type { StockDocumentPostingBase } from './stock/stock-document-posting.base';
import { StockIssuePostingAdapter } from './stock/stock-issue-posting.adapter';
import { StockTransferPostingAdapter } from './stock/stock-transfer-posting.adapter';
import {
  StockAdjustmentPostingAdapter,
  StockReceiptPostingAdapter,
} from './stock/stock-voucher-posting.adapters';

/**
 * Cổng nguồn của nhóm `STOCK`: phiếu xuất, phiếu nhập hàng mua, nhập khác, điều chỉnh, phiếu dịch vụ
 * không hóa đơn, xác nhận nhận hàng không qua kho và phiếu chi theo đơn mua Garage,
 * lần chốt phiếu nhập không có hóa đơn lần nhận tài sản của đơn mua chung, kỳ khấu hao, phiếu biến động tài sản và kỳ lương đã chốt. Id là uuid nên truyền id của loại nào cũng chỉ đúng một nguồn trả kết quả.
 */
@Injectable()
export class StockPostingSourceAdapter implements PostingSourcePort {
  readonly scope = 'STOCK' as const;
  private readonly adapters: StockDocumentPostingBase<never>[];

  constructor(
    issues: StockIssuePostingAdapter,
    goodsReceipts: GoodsReceiptPostingAdapter,
    receipts: StockReceiptPostingAdapter,
    adjustments: StockAdjustmentPostingAdapter,
    cases: ServiceCasePostingAdapter,
    acceptances: ProcurementAcceptancePostingAdapter,
    orderPayments: GarageOrderPaymentPostingAdapter,
    transfers: StockTransferPostingAdapter,
    noInvoices: ReceiptNoInvoicePostingAdapter,
    assetReceipts: AssetReceiptPostingAdapter,
    assetDepreciations: AssetDepreciationPostingAdapter,
    assetMovements: AssetMovementPostingAdapter,
    payrollRuns: PayrollRunPostingAdapter,
  ) {
    this.adapters = [
      issues,
      goodsReceipts,
      receipts,
      adjustments,
      cases,
      acceptances,
      orderPayments,
      transfers,
      noInvoices,
      assetReceipts,
      assetDepreciations,
      assetMovements,
      payrollRuns,
    ] as unknown as StockDocumentPostingBase<never>[];
  }

  get sourceTypes(): JournalSourceType[] {
    return this.adapters.map((adapter) => adapter.sourceType);
  }

  async find(
    manager: EntityManager,
    range: PostingSyncRange,
    limit: number,
  ): Promise<PostingSource[]> {
    const found: PostingSource[] = [];
    for (const adapter of this.adapters) {
      if (found.length >= limit) break;
      found.push(...(await adapter.find(manager, range, limit - found.length)));
    }
    return found;
  }

  async load(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<PostingSource | null> {
    const adapter = this.adapters.find((a) => a.sourceType === sourceType);
    return adapter ? adapter.load(manager, sourceId) : null;
  }
}

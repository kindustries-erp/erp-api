import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import { buildPagination } from '@/common/utils/paginated-result';
import type { FlowCommandMeta } from '@/v2/core/flows/base';
import type { CashflowLinkOptions } from '@/v2/core/flows/cashflow-links';
import {
  ErpAction,
  ErpResource,
  RbacAccessService,
} from '@/v2/core/platform/rbac';
import { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';

import { ManagementVoucherLinkAdapter } from '@/v2/modules/cashflow-vouchers-management/adapters/management-voucher-link.adapter';
import type {
  LinkInvoicesToVoucherDto,
  LinkVouchersToInvoiceDto,
} from './dto/cashflow-links-flow-finance.dto';
import {
  CashflowLinkSuggestionService,
  DEFAULT_SUGGESTION_LIMIT,
} from './services/cashflow-link-suggestion.service';
import { CashflowLinksFlowFinanceService } from './services/cashflow-links-flow-finance.service';
import { InvoiceVoucherLinkQueryService } from './services/invoice-voucher-link-query.service';

export interface CashflowLinksCaller {
  userId: string;
  branchId: string | undefined;
}

/**
 * Facade cashflow-links-flow-finance. Route đã đòi một trong hai quyền sao kê/sổ quỹ; facade kiểm tiếp
 * quyền theo NGUỒN thật của từng dòng tiền (BANK/CASH) và quyền xem hóa đơn trước khi gọi orchestrator.
 */
@Injectable()
export class CashflowLinksFlowFinanceFacade {
  constructor(
    private readonly dataSource: DataSource,
    private readonly flow: CashflowLinksFlowFinanceService,
    private readonly suggestions: CashflowLinkSuggestionService,
    private readonly vouchers: ManagementVoucherLinkAdapter,
    private readonly access: CashflowSourceAccessService,
    private readonly rbac: RbacAccessService,
    private readonly invoiceVouchers: InvoiceVoucherLinkQueryService,
  ) {}

  /** Dòng tiền đã gắn vào hóa đơn, chỉ nguồn được xem; `canUnlink` theo quyền sửa của nguồn. */
  async invoiceLinks(caller: CashflowLinksCaller, invoiceId: string) {
    const readable = await this.invoiceSources(caller, ErpAction.READ);
    const writable = await this.access.allowedSources(
      caller.userId,
      ErpAction.UPDATE,
    );
    const rows = await this.invoiceVouchers.linked(invoiceId, {
      sources: readable,
      branchId: caller.branchId ?? null,
    });
    const items = rows.map((row) => ({
      ...row,
      canUnlink: writable.includes(row.sourceType),
    }));
    return {
      items,
      pagination: buildPagination(1, Math.max(items.length, 1), items.length),
      extraData: { invoiceId },
    };
  }

  /** Dòng tiền có thể gắn, chỉ nguồn được sửa. */
  async voucherSuggestions(
    caller: CashflowLinksCaller,
    invoiceId: string,
    limit = DEFAULT_SUGGESTION_LIMIT,
    search?: string,
  ) {
    await this.invoiceSources(caller, ErpAction.READ);
    const sources = await this.access.allowedSources(
      caller.userId,
      ErpAction.UPDATE,
    );
    const items = await this.invoiceVouchers.candidates(
      invoiceId,
      { sources, branchId: caller.branchId ?? null },
      search,
      limit,
    );
    return {
      items,
      pagination: buildPagination(1, limit, items.length),
      extraData: { invoiceId },
    };
  }

  private async invoiceSources(caller: CashflowLinksCaller, action: ErpAction) {
    const sources = await this.access.allowedSources(caller.userId, action);
    if (!sources.length) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này');
    }
    await this.assertInvoiceRead(caller);
    return sources;
  }

  async linkInvoicesToVoucher(
    caller: CashflowLinksCaller,
    voucherId: string,
    dto: LinkInvoicesToVoucherDto,
    meta: FlowCommandMeta,
  ) {
    await this.guard(caller, [voucherId], ErpAction.UPDATE);
    return this.flow.linkInvoicesToVoucher(
      voucherId,
      dto.invoiceIds,
      meta,
      this.options(caller, dto.linkSource),
    );
  }

  async linkVouchersToInvoice(
    caller: CashflowLinksCaller,
    invoiceId: string,
    dto: LinkVouchersToInvoiceDto,
    meta: FlowCommandMeta,
  ) {
    await this.guard(caller, dto.voucherIds, ErpAction.UPDATE);
    return this.flow.linkVouchersToInvoice(
      invoiceId,
      dto.voucherIds,
      meta,
      this.options(caller, dto.linkSource),
    );
  }

  async unlink(
    caller: CashflowLinksCaller,
    voucherId: string,
    invoiceId: string,
    meta: FlowCommandMeta,
  ) {
    await this.guard(caller, [voucherId], ErpAction.UPDATE);
    return this.flow.unlink(voucherId, invoiceId, meta, this.options(caller));
  }

  async suggest(
    caller: CashflowLinksCaller,
    voucherId: string,
    limit?: number,
    search?: string,
  ) {
    await this.guard(caller, [voucherId], ErpAction.READ);
    const voucher = await this.suggestions.voucherOrThrow(
      voucherId,
      caller.branchId ?? null,
    );
    return this.suggestions.suggest(voucher, limit, search);
  }

  /** Dòng tiền phải thuộc phạm vi chi nhánh, user có quyền theo nguồn và quyền xem hóa đơn. */
  private async guard(
    caller: CashflowLinksCaller,
    voucherIds: string[],
    action: ErpAction,
  ): Promise<void> {
    const ids = [...new Set(voucherIds)];
    const rows = await this.vouchers.readVouchers(
      this.dataSource.manager,
      ids,
      caller.branchId ?? null,
    );
    if (rows.length !== ids.length) {
      throw new NotFoundException('Không tìm thấy dòng tiền');
    }
    for (const source of new Set(rows.map((r) => r.sourceType))) {
      await this.access.assertSource(caller.userId, source, action);
    }
    await this.assertInvoiceRead(caller);
  }

  private async assertInvoiceRead(caller: CashflowLinksCaller): Promise<void> {
    const canReadInvoices = await this.rbac.hasAllPermissions(caller.userId, [
      { resource: ErpResource.INVOICES, action: ErpAction.READ },
    ]);
    if (!canReadInvoices) {
      throw new ForbiddenException('Bạn không có quyền xem hóa đơn');
    }
  }

  private options(
    caller: CashflowLinksCaller,
    source = 'MANUAL',
  ): CashflowLinkOptions {
    return { branchId: caller.branchId ?? null, source };
  }
}

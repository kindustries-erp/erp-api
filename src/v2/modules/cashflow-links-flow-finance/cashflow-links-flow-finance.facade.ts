import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import type { CashflowLinkResult } from '@/v2/core/cashflow-links-flow-core';
import { ErpAction, ErpResource, RbacAccessService } from '@/v2/core/rbac-core';
import { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';

import { ManagementVoucherLinkAdapter } from './adapters/management-voucher-link.adapter';
import type {
  LinkInvoicesToVoucherDto,
  LinkVouchersToInvoiceDto,
} from './dto/cashflow-links-flow-finance.dto';
import { CashflowLinkSuggestionService } from './services/cashflow-link-suggestion.service';
import { CashflowLinksFlowFinanceService } from './services/cashflow-links-flow-finance.service';

export interface CashflowLinksCaller {
  userId: string;
  branchId: string | undefined;
}

/** Response của một lần link: cặp đã thêm và cặp đã có sẵn. */
export function toLinkResponse(result: CashflowLinkResult) {
  return {
    linked: result.linked,
    skipped: result.skipped,
    linkedCount: result.linked.length,
    skippedCount: result.skipped.length,
  };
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
  ) {}

  async linkInvoicesToVoucher(
    caller: CashflowLinksCaller,
    voucherId: string,
    dto: LinkInvoicesToVoucherDto,
  ) {
    await this.guard(caller, [voucherId], ErpAction.UPDATE);
    return toLinkResponse(
      await this.flow.linkInvoicesToVoucher(
        voucherId,
        dto.invoiceIds,
        this.meta(caller, dto),
      ),
    );
  }

  async linkVouchersToInvoice(
    caller: CashflowLinksCaller,
    invoiceId: string,
    dto: LinkVouchersToInvoiceDto,
  ) {
    await this.guard(caller, dto.voucherIds, ErpAction.UPDATE);
    return toLinkResponse(
      await this.flow.linkVouchersToInvoice(
        invoiceId,
        dto.voucherIds,
        this.meta(caller, dto),
      ),
    );
  }

  async unlink(
    caller: CashflowLinksCaller,
    voucherId: string,
    invoiceId: string,
  ) {
    await this.guard(caller, [voucherId], ErpAction.UPDATE);
    const pair = await this.flow.unlink(
      voucherId,
      invoiceId,
      this.meta(caller),
    );
    return { ...pair, unlinked: true };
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
    const canReadInvoices = await this.rbac.hasAllPermissions(caller.userId, [
      { resource: ErpResource.INVOICES, action: ErpAction.READ },
    ]);
    if (!canReadInvoices) {
      throw new ForbiddenException('Bạn không có quyền xem hóa đơn');
    }
  }

  private meta(
    caller: CashflowLinksCaller,
    dto?: { note?: string; linkSource?: string },
  ) {
    return {
      actorId: caller.userId || null,
      branchId: caller.branchId ?? null,
      note: dto?.note ?? null,
      source: dto?.linkSource ?? 'MANUAL',
    };
  }
}

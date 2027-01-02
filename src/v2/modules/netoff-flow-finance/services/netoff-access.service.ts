import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import {
  ErpAction,
  ErpResource,
  RbacAccessService,
} from '@/v2/core/platform/rbac';
import { ManagementVoucherLinkAdapter } from '@/v2/modules/cashflow-vouchers-management/adapters/management-voucher-link.adapter';
import { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';
import type { CashflowManagementSourceType } from '@/v2/modules/cashflow-vouchers-management/entities/cashflow-voucher-management.entity';

export interface NetoffCaller {
  userId: string;
  branchId: string | undefined;
}

/** Quyền của cấn trừ: theo nguồn thật (BANK/CASH), quyền xem hóa đơn và chi nhánh đang chọn. */
@Injectable()
export class NetoffAccessService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly vouchers: ManagementVoucherLinkAdapter,
    private readonly access: CashflowSourceAccessService,
    private readonly rbac: RbacAccessService,
  ) {}

  /** Mọi dòng tiền phải thấy được và người gọi có quyền `action` trên nguồn của nó. */
  async assertVouchers(
    caller: NetoffCaller,
    sourceIds: string[],
    action: ErpAction,
  ) {
    const ids = [...new Set(sourceIds)];
    const rows = await this.visibleVouchers(caller, ids);
    if (rows.length !== ids.length) {
      throw new NotFoundException('Không tìm thấy dòng tiền');
    }
    for (const source of new Set(rows.map((r) => r.sourceType))) {
      await this.access.assertSource(caller.userId, source, action);
    }
    await this.assertInvoices(caller);
    return rows;
  }

  visibleVouchers(caller: NetoffCaller, ids: string[]) {
    return this.vouchers.readVouchers(
      this.dataSource.manager,
      ids,
      caller.branchId ?? null,
    );
  }

  async assertSource(
    caller: NetoffCaller,
    sourceType: CashflowManagementSourceType,
    action: ErpAction,
  ): Promise<void> {
    await this.access.assertSource(caller.userId, sourceType, action);
    await this.assertInvoices(caller);
  }

  async allowedSources(caller: NetoffCaller, action?: ErpAction) {
    const allowed = await this.access.allowedSources(caller.userId, action);
    if (!allowed.length) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này');
    }
    await this.assertInvoices(caller);
    return allowed;
  }

  /** Mục đích, ghi chú hóa đơn nằm trên hóa đơn nên cần quyền sửa hóa đơn, ngoài quyền sửa dòng tiền. */
  async assertInvoiceUpdate(caller: NetoffCaller): Promise<void> {
    const allowed = await this.rbac.hasAllPermissions(caller.userId, [
      { resource: ErpResource.INVOICES, action: ErpAction.UPDATE },
    ]);
    if (!allowed) {
      throw new ForbiddenException('Bạn không có quyền sửa hóa đơn');
    }
  }

  private async assertInvoices(caller: NetoffCaller): Promise<void> {
    const allowed = await this.rbac.hasAllPermissions(caller.userId, [
      { resource: ErpResource.INVOICES, action: ErpAction.READ },
    ]);
    if (!allowed)
      throw new ForbiddenException('Bạn không có quyền xem hóa đơn');
  }
}

import { ForbiddenException, Injectable } from '@nestjs/common';

import {
  ErpAction,
  ErpResource,
  RbacAccessService,
} from '@/v2/core/platform/rbac';
import { GarageManagementCandidatesService } from '@/v2/modules/cashflow-garage/services/garage-management-candidates.service';
import { CashflowSourceAccessService } from '@/v2/modules/cashflow-vouchers-management/services/cashflow-source-access.service';
import { NetoffAccessService } from '@/v2/modules/netoff-flow-finance/services/netoff-access.service';

import type {
  ReleaseDebtDto,
  SettleDebtDto,
} from '../dto/case-settlement-request.dto';
import type { SettlementPermissionsDto } from '../dto/case-settlement-response.types';

export interface SettlementCaller {
  userId: string;
  /** Chi nhánh đang chọn; trống là mọi chi nhánh. */
  branchId: string | undefined;
  /** Chi nhánh bắt buộc khi quyền bị giới hạn. */
  strictBranchId: string | undefined;
}

type Permission = { resource: ErpResource; action: ErpAction };

const cashflow = (action: ErpAction): Permission => ({
  resource: ErpResource.GARAGE_CASHFLOW,
  action,
});
const INVOICE_WRITE: Permission[] = [
  { resource: ErpResource.GARAGE_DEBTS, action: ErpAction.UPDATE },
  { resource: ErpResource.INVOICES, action: ErpAction.READ },
];

/** Quyền từng bước của một lệnh ghép, đúng bằng quyền của route làm riêng bước đó. */
@Injectable()
export class CaseSettlementAccessService {
  constructor(
    private readonly rbac: RbacAccessService,
    private readonly sources: CashflowSourceAccessService,
    private readonly lines: GarageManagementCandidatesService,
    private readonly netoff: NetoffAccessService,
  ) {}

  async assertSettle(caller: SettlementCaller, dto: SettleDebtDto) {
    const { payment } = dto;
    if (payment) {
      await this.assertAll(caller, [
        cashflow(
          payment.kind === 'VOUCHER' ? ErpAction.UPDATE : ErpAction.CREATE,
        ),
      ]);
      if (payment.statementId && payment.kind !== 'CASH') {
        await this.lines.assertCanLink(
          caller.userId,
          payment.voucherId ?? null,
          payment.statementId,
        );
      }
    }
    if (dto.invoices?.length) await this.assertAll(caller, INVOICE_WRITE);
    // Lệnh chỉ có phần cấn mà thiếu quyền thì không còn gì để lưu: báo lỗi thay vì bỏ qua.
    if (dto.netting && !payment && !dto.invoices?.length) {
      const { permissions } = await this.view(caller.userId);
      if (!permissions.net) {
        throw new ForbiddenException(
          'Bạn không có quyền thực hiện thao tác này',
        );
      }
    }
  }

  async assertRelease(caller: SettlementCaller, dto: ReleaseDebtDto) {
    if (dto.voucherId) {
      await this.assertAll(caller, [
        cashflow(dto.cancelVoucher ? ErpAction.DELETE : ErpAction.UPDATE),
      ]);
      if (!dto.cancelVoucher) {
        await this.lines.assertCanUnlink(
          caller.userId,
          caller.branchId,
          dto.voucherId,
        );
      }
    }
    if (dto.allocationIds?.length) await this.assertAll(caller, INVOICE_WRITE);
  }

  /** Cấn thêm sao kê với hóa đơn cần quyền sửa nguồn của dòng tiền và quyền xem hóa đơn. */
  async canNet(caller: SettlementCaller, lineIds: string[]): Promise<boolean> {
    try {
      await this.netoff.assertVouchers(
        { userId: caller.userId, branchId: caller.strictBranchId },
        lineIds,
        ErpAction.UPDATE,
      );
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  }

  async view(userId: string) {
    const has = (...list: Permission[]) =>
      this.rbac.hasAllPermissions(userId, list);
    const [
      vouchers,
      invoices,
      sources,
      editable,
      create,
      update,
      cancel,
      invoice,
    ] = await Promise.all([
      has(cashflow(ErpAction.READ)),
      has(INVOICE_WRITE[1]),
      this.sources.allowedSources(userId),
      this.sources.allowedSources(userId, ErpAction.UPDATE),
      has(cashflow(ErpAction.CREATE)),
      has(cashflow(ErpAction.UPDATE)),
      has(cashflow(ErpAction.DELETE)),
      has(...INVOICE_WRITE),
    ]);
    const permissions: SettlementPermissionsDto = {
      pay: create,
      statement: update && sources.length > 0,
      cancel,
      invoice,
      net: invoices && editable.length > 0,
    };
    return { vouchers, invoices, sources, permissions };
  }

  private async assertAll(caller: SettlementCaller, list: Permission[]) {
    if (!(await this.rbac.hasAllPermissions(caller.userId, list))) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này');
    }
  }
}

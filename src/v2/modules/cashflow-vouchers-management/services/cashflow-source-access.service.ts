import { ForbiddenException, Injectable } from '@nestjs/common';

import {
  ErpAction,
  ErpResource,
  RbacAccessService,
} from '@/v2/core/platform/rbac';
import type { CashflowManagementSourceType } from '../entities/cashflow-voucher-management.entity';

/** Quyền theo nguồn: sao kê NH dùng `BANK_STATEMENTS`, sổ quỹ dùng `CASH_STATEMENTS`. */
export const SOURCE_RESOURCE: Record<
  CashflowManagementSourceType,
  ErpResource
> = {
  BANK: ErpResource.BANK_STATEMENTS,
  CASH: ErpResource.CASH_STATEMENTS,
};

const SOURCES: CashflowManagementSourceType[] = ['BANK', 'CASH'];

/**
 * Giới hạn nguồn dữ liệu theo quyền của user. Route đã yêu cầu ít nhất một trong hai quyền đọc;
 * service này thu hẹp tiếp: chỉ có một quyền thì ép `sourceType`, xin nguồn không có quyền thì 403.
 */
@Injectable()
export class CashflowSourceAccessService {
  constructor(private readonly rbac: RbacAccessService) {}

  async allowedSources(
    userId: string,
    action: ErpAction = ErpAction.READ,
  ): Promise<CashflowManagementSourceType[]> {
    const checks = await Promise.all(
      SOURCES.map((s) =>
        this.rbac.hasAllPermissions(userId, [
          { resource: SOURCE_RESOURCE[s], action },
        ]),
      ),
    );
    return SOURCES.filter((_, i) => checks[i]);
  }

  /** `sourceType` dùng để lọc: giữ nguồn được xin nếu có quyền; không xin mà chỉ có một quyền thì ép nguồn đó. */
  async resolveSourceType(
    userId: string,
    requested?: string,
    action: ErpAction = ErpAction.READ,
  ): Promise<CashflowManagementSourceType | undefined> {
    const allowed = await this.allowedSources(userId, action);
    if (!allowed.length) {
      throw new ForbiddenException('Bạn không có quyền thực hiện thao tác này');
    }
    if (requested === 'BANK' || requested === 'CASH') {
      if (!allowed.includes(requested)) {
        throw new ForbiddenException(
          'Bạn không có quyền với nguồn dữ liệu này',
        );
      }
      return requested;
    }
    return allowed.length === 1 ? allowed[0] : undefined;
  }

  async assertSource(
    userId: string,
    sourceType: CashflowManagementSourceType,
    action: ErpAction = ErpAction.READ,
  ): Promise<void> {
    const ok = await this.rbac.hasAllPermissions(userId, [
      { resource: SOURCE_RESOURCE[sourceType], action },
    ]);
    if (!ok) {
      throw new ForbiddenException('Bạn không có quyền với nguồn dữ liệu này');
    }
  }
}

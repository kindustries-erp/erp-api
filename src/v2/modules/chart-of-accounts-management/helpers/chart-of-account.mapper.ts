import type { ChartOfAccountResponseDto } from '../dto/chart-of-account-response.dto';
import type { ChartOfAccount } from '../entities/chart-of-account.entity';

/** Chuyển entity sang response DTO. Hàm thuần, không gọi DB. */
export function toChartOfAccountResponse(
  entity: ChartOfAccount,
): ChartOfAccountResponseDto {
  const parent = entity.parent;
  return {
    id: entity.id,
    accountCode: entity.accountCode,
    accountName: entity.accountName,
    accountType: entity.accountType,
    parentId: entity.parentId ?? null,
    parent: parent
      ? { id: parent.id, code: parent.accountCode, name: parent.accountName }
      : null,
    description: entity.description ?? null,
    isActive: entity.isActive,
    isSplit: entity.isSplit ?? false,
    isPostable: entity.isPostable ?? true,
    baseAccountId: entity.baseAccountId ?? null,
    branchId: entity.branchId ?? null,
    invoiceFlag: entity.invoiceFlag ?? null,
    extraData: entity.extraData ?? {},
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

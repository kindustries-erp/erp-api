import {
  toVoucherResponse,
  toVoucherSummaryResponse,
} from '@/v2/core/flows/inventory-movements';
import {
  GARAGE_ISSUE_PENDING_REASONS,
  type GarageIssueListItemResponseDto,
  type GarageIssuePendingDto,
  type GarageIssueResponseDto,
} from '../dto/inventory-movements-garage-issue-response.dto';
import type { InventoryMovementsGarageIssue } from '../entities/inventory-movements-garage-issue.entity';
import type { InventoryMovementsGarageIssueLine } from '../entities/inventory-movements-garage-issue-line.entity';

type IssueHeader = Pick<InventoryMovementsGarageIssue, 'status' | 'extraData'>;

/** Lý do chờ chỉ có nghĩa khi phiếu còn nháp; phiếu đã ghi sổ hoặc đã hủy thì bỏ qua. */
export function readIssuePending(
  issue: IssueHeader,
): GarageIssuePendingDto | null {
  if (issue.status !== 'DRAFT') return null;
  const pending = (issue.extraData ?? {}).pending as
    | Partial<GarageIssuePendingDto>
    | undefined;
  if (!pending || !GARAGE_ISSUE_PENDING_REASONS.includes(pending.reason!)) {
    return null;
  }
  return {
    reason: pending.reason!,
    itemCodes: Array.isArray(pending.itemCodes)
      ? pending.itemCodes.map(String)
      : [],
  };
}

function sourceFields(
  issue: InventoryMovementsGarageIssue,
  sourceCode: string | null,
) {
  const pending = readIssuePending(issue);
  return {
    sourceType: issue.sourceType ?? null,
    sourceId: issue.sourceId ?? null,
    sourceCode,
    pendingReason: pending?.reason ?? null,
    pendingItemCodes: pending?.itemCodes ?? [],
  };
}

export function toGarageIssueSummary(
  issue: InventoryMovementsGarageIssue,
  sourceCode: string | null,
): GarageIssueListItemResponseDto {
  return {
    ...toVoucherSummaryResponse(issue),
    ...sourceFields(issue, sourceCode),
  };
}

export function toGarageIssueResponse(
  issue: InventoryMovementsGarageIssue,
  lines: InventoryMovementsGarageIssueLine[],
  sourceCode: string | null,
): GarageIssueResponseDto {
  return {
    ...toVoucherResponse(issue, lines),
    ...sourceFields(issue, sourceCode),
  };
}

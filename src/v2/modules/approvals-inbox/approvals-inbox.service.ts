import { Inject, Injectable } from '@nestjs/common';
import { toPagedList } from '@/common/utils/paginated-result';
import type {
  ApprovalInboxContext,
  ApprovalInboxItem,
  ApprovalInboxSource,
} from '@/v2/core/engines/approval';
import {
  checkPermissionMatch,
  RbacAccessService,
  resolveRouteBranchScope,
} from '@/v2/core/platform/rbac';
import { ApprovalActorService } from '@/v2/modules/approval-management/services/approval-actor.service';
import { APPROVAL_INBOX_SOURCE_LIMIT } from './config/approvals-inbox.config';
import type {
  ApprovalInboxCountResponseDto,
  ApprovalInboxListResponseDto,
} from './dto/approvals-inbox-response.dto';
import type { QueryApprovalsInboxDto } from './dto/query-approvals-inbox.dto';

/** DI token: danh sách nguồn chứng từ chờ duyệt, theo thứ tự hiển thị. */
export const APPROVAL_INBOX_SOURCE_LIST = Symbol('APPROVAL_INBOX_SOURCE_LIST');

/**
 * Hộp "Chờ tôi duyệt". Chỉ đọc: gom chứng từ chờ duyệt từ các nguồn mà người xem
 * có quyền duyệt. Nguồn không đủ quyền thì không truy vấn và không lộ số đếm.
 */
@Injectable()
export class ApprovalsInboxService {
  constructor(
    @Inject(APPROVAL_INBOX_SOURCE_LIST)
    private readonly sources: readonly ApprovalInboxSource[],
    private readonly rbac: RbacAccessService,
    private readonly actors: ApprovalActorService,
  ) {}

  async list(
    ctx: ApprovalInboxContext,
    query: QueryApprovalsInboxDto,
  ): Promise<ApprovalInboxListResponseDto> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const allowed = await this.allowedSources(ctx);
    const docType: string | undefined = query.docType;
    const picked = docType
      ? allowed.filter((s) => s.source.docType === docType)
      : allowed;

    const perSource = await Promise.all(
      picked.map(async ({ source, ctx: scoped }) => {
        const [count, items] = await Promise.all([
          source.count(scoped),
          source.list(scoped, APPROVAL_INBOX_SOURCE_LIMIT),
        ]);
        return { docType: source.docType, count, items };
      }),
    );

    const merged = perSource
      .flatMap((s) => s.items)
      .sort(
        (a, b) =>
          b.submittedAt.localeCompare(a.submittedAt) ||
          a.docType.localeCompare(b.docType) ||
          a.id.localeCompare(b.id),
      );
    const pageItems = merged.slice((page - 1) * pageSize, page * pageSize);

    return toPagedList(
      await this.withRequesterNames(pageItems),
      page,
      pageSize,
      merged.length,
      {
        truncatedTypes: perSource
          .filter((s) => s.count > s.items.length)
          .map((s) => s.docType),
        sourceLimit: APPROVAL_INBOX_SOURCE_LIMIT,
      },
    );
  }

  async count(
    ctx: ApprovalInboxContext,
  ): Promise<ApprovalInboxCountResponseDto> {
    const allowed = await this.allowedSources(ctx);
    const counts = await Promise.all(allowed.map((s) => s.source.count(s.ctx)));
    const byType: Record<string, number> = {};
    allowed.forEach(({ source }, index) => {
      byType[source.docType] = counts[index];
    });
    return {
      total: counts.reduce((sum, n) => sum + n, 0),
      byType,
      types: allowed.map((s) => s.source.docType),
    };
  }

  /**
   * Một lần đọc quyền của người xem, rồi lọc nguồn theo quyền duyệt của từng loại.
   * Quyền duyệt bị giới hạn chi nhánh (conditions.branchIds) thì nguồn đó chỉ trả
   * chứng từ của các chi nhánh được phép, dù client có gửi header chi nhánh hay không.
   */
  private async allowedSources(
    ctx: ApprovalInboxContext,
  ): Promise<{ source: ApprovalInboxSource; ctx: ApprovalInboxContext }[]> {
    const grants = await this.rbac.getUserPermissions(ctx.userId);
    return this.sources
      .filter((source) =>
        source.permissions.every((req) =>
          checkPermissionMatch(grants, req.resource, req.action),
        ),
      )
      .map((source) => {
        const scope = resolveRouteBranchScope(grants, [...source.permissions]);
        if (!scope.restricted) return { source, ctx };
        const picked =
          ctx.branchId && scope.branchIds.includes(ctx.branchId)
            ? [ctx.branchId]
            : scope.branchIds;
        return { source, ctx: { ...ctx, strictBranchIds: picked } };
      });
  }

  /** Điền tên người gửi cho các dòng chỉ có id (một truy vấn cho cả trang). */
  private async withRequesterNames(
    items: ApprovalInboxItem[],
  ): Promise<ApprovalInboxItem[]> {
    const ids = items
      .filter((item) => item.requesterId && !item.requesterName)
      .map((item) => item.requesterId);
    if (ids.length === 0) return items;
    const people = await this.actors.resolve(ids);
    return items.map((item) => {
      if (item.requesterName || !item.requesterId) return item;
      const person = people.get(item.requesterId);
      return { ...item, requesterName: person?.name ?? person?.email ?? null };
    });
  }
}

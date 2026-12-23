import { Inject, Injectable } from '@nestjs/common';
import { toPagedList } from '@/common/utils/paginated-result';
import type {
  ApprovalInboxContext,
  ApprovalInboxItem,
  ApprovalInboxSource,
} from '@/v2/core/engines/approval';
import { RbacAccessService } from '@/v2/core/platform/rbac';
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
    const allowed = await this.allowedSources(ctx.userId);
    const docType: string | undefined = query.docType;
    const picked = docType
      ? allowed.filter((s) => s.docType === docType)
      : allowed;

    const perSource = await Promise.all(
      picked.map(async (source) => {
        const [count, items] = await Promise.all([
          source.count(ctx),
          source.list(ctx, APPROVAL_INBOX_SOURCE_LIMIT),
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
    const allowed = await this.allowedSources(ctx.userId);
    const counts = await Promise.all(allowed.map((s) => s.count(ctx)));
    const byType: Record<string, number> = {};
    allowed.forEach((source, index) => {
      byType[source.docType] = counts[index];
    });
    return {
      total: counts.reduce((sum, n) => sum + n, 0),
      byType,
      types: allowed.map((s) => s.docType),
    };
  }

  /** Một lần đọc quyền của người xem, rồi lọc nguồn theo quyền duyệt của từng loại. */
  private async allowedSources(userId: string): Promise<ApprovalInboxSource[]> {
    const checks = await Promise.all(
      this.sources.map((source) =>
        this.rbac.hasAllPermissions(userId, [...source.permissions]),
      ),
    );
    return this.sources.filter((_, index) => checks[index]);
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

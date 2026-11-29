import { ForbiddenException, Injectable } from '@nestjs/common';
import type { TraceabilityGraphDto } from '@/common/dto/document-traceability.dto';
import { DocumentTraceabilityService } from '@/common/services/document-traceability.service';
import { buildPagination } from '@/common/utils/paginated-result';
import type { CaseLinkedInvoiceListResponse } from '../dto/case-financials.types';
import { applyCaseFiguresToGraph } from '../helpers/case-traceability.mapper';
import { LegacyCaseReader } from '../legacy-source/legacy-case.reader';
import { CaseDetailQueryService } from './case-detail-query.service';

/**
 * Chứng từ liên kết của một vụ việc (chỉ đọc). Luôn lấy vụ việc qua `CaseDetailQueryService` trước
 * để kiểm chi nhánh và xóa mềm, vì service sơ đồ dùng chung không kiểm hai điều này.
 */
@Injectable()
export class CaseDocumentsQueryService {
  constructor(
    private readonly detail: CaseDetailQueryService,
    private readonly legacy: LegacyCaseReader,
    private readonly traceability: DocumentTraceabilityService,
  ) {}

  async linkedInvoices(
    branchId: string | undefined,
    id: string,
  ): Promise<CaseLinkedInvoiceListResponse> {
    const item = await this.detail.findById(branchId, id);
    const items = await this.legacy.linkedInvoices(item.id);
    return {
      items,
      pagination: buildPagination(1, Math.max(items.length, 1), items.length),
    };
  }

  /** Service dùng chung bỏ qua che dữ liệu khi không có user id, nên thiếu id thì từ chối. */
  async traceabilityGraph(
    branchId: string | undefined,
    id: string,
    userId: string | undefined,
  ): Promise<TraceabilityGraphDto> {
    if (!userId) throw new ForbiddenException('Không xác định được người dùng');
    const item = await this.detail.findById(branchId, id);
    const graph = await this.traceability.getGarageCaseTraceabilityGraph(
      item.id,
      { sub: userId },
    );
    return applyCaseFiguresToGraph(graph, item);
  }
}

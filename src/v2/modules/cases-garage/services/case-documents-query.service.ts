import { Injectable } from '@nestjs/common';
import type { TraceabilityGraphDto } from '@/common/dto/document-traceability.dto';
import { buildPagination } from '@/common/utils/paginated-result';
import { DocumentGraphService } from '@/v2/core/engines/document-graph';
import type { CaseLinkedInvoiceListResponse } from '../dto/case-financials.types';
import { applyCaseFiguresToGraph } from '../helpers/case-traceability.mapper';
import { LegacyCaseReader } from '../legacy-source/legacy-case.reader';
import { CaseDetailQueryService } from './case-detail-query.service';
import { CaseGraphReader } from './case-graph.reader';

/**
 * Chứng từ liên kết của một vụ việc (chỉ đọc). Luôn lấy vụ việc qua `CaseDetailQueryService` trước
 * để kiểm chi nhánh và xóa mềm, vì lõi sơ đồ không kiểm hai điều này.
 */
@Injectable()
export class CaseDocumentsQueryService {
  constructor(
    private readonly detail: CaseDetailQueryService,
    private readonly legacy: LegacyCaseReader,
    private readonly graphs: DocumentGraphService,
    private readonly reader: CaseGraphReader,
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

  /** Sơ đồ chứng từ liên kết, chỉ đọc dữ liệu V2; số tiền của phiếu gốc lấy theo chi tiết phiếu. */
  async traceabilityGraph(
    branchId: string | undefined,
    id: string,
    userId: string | undefined,
  ): Promise<TraceabilityGraphDto> {
    const item = await this.detail.findById(branchId, id);
    const graph = await this.graphs.build(this.reader, item.id, userId);
    return applyCaseFiguresToGraph(graph, item);
  }
}

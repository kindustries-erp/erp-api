import { Injectable } from '@nestjs/common';

import type { TraceabilityGraphDto } from '@/common/dto/document-traceability.dto';
import { DocumentGraphService } from '@/v2/core/engines/document-graph';

import {
  FinanceGraphReader,
  type FinanceGraphRootType,
} from './finance-graph.reader';

/**
 * Sơ đồ chứng từ liên kết của tài chính và garage, chỉ đọc dữ liệu V2. Lõi không kiểm chi nhánh, xóa mềm
 * hay quyền trên chứng từ gốc, nên module gọi phải kiểm trước.
 */
@Injectable()
export class FinanceGraphService {
  constructor(
    private readonly graphs: DocumentGraphService,
    private readonly reader: FinanceGraphReader,
  ) {}

  build(
    docType: FinanceGraphRootType,
    id: string,
    userId: string | undefined,
  ): Promise<TraceabilityGraphDto> {
    return this.graphs.build(
      {
        root: (rootId) => this.reader.root(docType, rootId),
        expand: (node) => this.reader.expand(node),
        branchesOf: (nodes) => this.reader.branchesOf(nodes),
      },
      id,
      userId,
    );
  }
}

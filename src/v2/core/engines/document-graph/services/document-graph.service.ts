import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import type {
  TraceabilityEdgeDto,
  TraceabilityGraphDto,
  TraceabilityNodeDto,
  TraceabilityNodeType,
  TraceabilitySummaryDto,
} from '@/common/dto/document-traceability.dto';
import {
  ErpAction,
  ErpResource,
  RbacAccessService,
} from '@/v2/core/platform/rbac';

import type { DocumentGraphReader } from '../contracts/document-graph.contract';
import {
  walkDocumentGraph,
  type WalkedGraph,
} from '../helpers/document-graph.walker';

/** Đọc được một trong các tài nguyên là xem được; phần tử đầu là tài nguyên báo cho web. */
const READ_RESOURCES: Partial<Record<TraceabilityNodeType, ErpResource[]>> = {
  INVOICE: [ErpResource.INVOICES],
  BANK_TXN: [ErpResource.BANK_STATEMENTS, ErpResource.CASH_STATEMENTS],
  PURCHASE_ORDER: [ErpResource.PURCHASE_ORDERS],
  SALES_ORDER: [ErpResource.SALES_ORDERS],
  GOODS_RECEIPT: [ErpResource.GOODS_RECEIPTS],
  GOODS_ISSUE: [ErpResource.GOODS_ISSUES],
  INVENTORY_ITEM: [ErpResource.INVENTORY_ITEMS],
  PRODUCTION_ORDER: [ErpResource.PRODUCTION],
  BOM: [ErpResource.BOM],
  JOURNAL_ENTRY: [ErpResource.JOURNAL_ENTRIES],
  GARAGE_CASE: [ErpResource.GARAGE],
};

/** Loại chưa khai báo thì chỉ quản trị xem được. */
const resourcesOf = (docType: TraceabilityNodeType): ErpResource[] =>
  READ_RESOURCES[docType] ?? [ErpResource.SUPER_ADMIN];

type WalkedNode = WalkedGraph['nodes'][number];

const restrictedNode = (node: WalkedNode): TraceabilityNodeDto => ({
  id: node.id,
  docType: node.docType,
  docNo: '***',
  title: 'Chứng từ bảo mật',
  date: node.date ? node.date.slice(0, 7) : null,
  amount: null,
  netOffAmount: null,
  status: 'RESTRICTED',
  statusVariant: 'outline',
  isCurrent: false,
  depth: node.depth,
  partnerName: null,
  hasPermission: false,
  restricted: true,
  requiredResource: resourcesOf(node.docType)[0],
  metadata: {},
});

/** Tiền trên cạnh của chứng từ bị che cũng phải che, kể cả trong nhãn. */
const restrictedEdge = (edge: TraceabilityEdgeDto): TraceabilityEdgeDto => ({
  ...edge,
  label: null,
  amount: null,
});

function summarize(
  rootAmount: number,
  nodes: TraceabilityNodeDto[],
  edges: TraceabilityEdgeDto[],
): TraceabilitySummaryDto {
  const totalNetOffAmount = edges
    .filter((edge) => edge.relationType === 'NET_OFF')
    .reduce((sum, edge) => sum + Number(edge.amount ?? 0), 0);
  return {
    totalAmount: rootAmount,
    totalNetOffAmount,
    matchRatio:
      rootAmount > 0
        ? Math.min(100, Math.round((totalNetOffAmount / rootAmount) * 100))
        : 0,
    directCount: nodes.filter((node) => node.depth === 1).length,
    transitiveCount: nodes.filter((node) => node.depth > 1).length,
  };
}

/**
 * Dựng sơ đồ chứng từ liên kết từ bộ đọc của module. Chứng từ gốc không bị che: module gọi phải kiểm
 * quyền xem chứng từ gốc trước.
 */
@Injectable()
export class DocumentGraphService {
  constructor(private readonly rbac: RbacAccessService) {}

  async build(
    reader: DocumentGraphReader,
    rootId: string,
    userId: string | undefined,
  ): Promise<TraceabilityGraphDto> {
    if (!userId) throw new ForbiddenException('Không xác định được người dùng');
    const walked = await walkDocumentGraph(reader, rootId);
    if (!walked) throw new NotFoundException('Không tìm thấy chứng từ gốc');

    const readable = await this.readableTypes(walked, userId);
    const nodes = walked.nodes.map((node): TraceabilityNodeDto => {
      const isCurrent = node.depth === 0;
      if (!isCurrent && !readable.has(node.docType))
        return restrictedNode(node);
      return {
        ...node,
        isCurrent,
        hasPermission: true,
        restricted: false,
        requiredResource: resourcesOf(node.docType)[0],
      };
    });
    const hidden = new Set(nodes.filter((n) => n.restricted).map((n) => n.id));
    const edges = walked.edges.map((edge) =>
      hidden.has(edge.source) || hidden.has(edge.target)
        ? restrictedEdge(edge)
        : edge,
    );
    const root = walked.nodes[0];
    return {
      rootId: root.id,
      rootType: root.docType,
      nodes,
      edges,
      summary: summarize(Number(root.amount ?? 0), nodes, edges),
    };
  }

  private async readableTypes(
    walked: WalkedGraph,
    userId: string,
  ): Promise<Set<TraceabilityNodeType>> {
    const types = new Set(walked.nodes.slice(1).map((node) => node.docType));
    const checked = await Promise.all(
      [...types].map(async (docType) => ({
        docType,
        allowed: await this.rbac.hasAnyPermission(
          userId,
          resourcesOf(docType).map((resource) => ({
            resource,
            action: ErpAction.READ,
          })),
        ),
      })),
    );
    return new Set(checked.filter((c) => c.allowed).map((c) => c.docType));
  }
}

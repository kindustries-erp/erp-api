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
  checkPermissionMatch,
  ErpAction,
  ErpResource,
  RbacAccessService,
  resolveRouteBranchScope,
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

/** Quyền đọc một loại chứng từ: `null` là đọc mọi chi nhánh, mảng là chỉ các chi nhánh đó. */
type TypeAccess = Map<TraceabilityNodeType, string[] | null>;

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

    const linked = walked.nodes.slice(1);
    const access = await this.typeAccess(linked, userId);
    const branches = await this.branchesOfScoped(reader, linked, access);
    const canRead = (node: WalkedNode): boolean => {
      const allowed = access.get(node.docType);
      if (allowed === undefined) return false;
      if (allowed === null) return true;
      // Quyền giới hạn chi nhánh: chứng từ chưa gán chi nhánh hoặc không rõ chi nhánh cũng bị che.
      return (branches.get(node.id) ?? []).some((id) => allowed.includes(id));
    };
    const nodes = walked.nodes.map((node): TraceabilityNodeDto => {
      const isCurrent = node.depth === 0;
      if (!isCurrent && !canRead(node)) return restrictedNode(node);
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

  /** Một lần đọc quyền: loại nào đọc được, và nếu quyền bị giới hạn thì ở những chi nhánh nào. */
  private async typeAccess(
    linked: WalkedNode[],
    userId: string,
  ): Promise<TypeAccess> {
    const grants = await this.rbac.getUserPermissions(userId);
    const access: TypeAccess = new Map();
    for (const docType of new Set(linked.map((node) => node.docType))) {
      const required = resourcesOf(docType).map((resource) => ({
        resource,
        action: ErpAction.READ,
      }));
      const allowed = required.some((req) =>
        checkPermissionMatch(grants, req.resource, req.action),
      );
      if (!allowed) continue;
      const scope = resolveRouteBranchScope(grants, [], required);
      access.set(docType, scope.restricted ? scope.branchIds : null);
    }
    return access;
  }

  /** Chỉ hỏi chi nhánh của những chứng từ thuộc loại mà quyền đọc bị giới hạn. */
  private async branchesOfScoped(
    reader: DocumentGraphReader,
    linked: WalkedNode[],
    access: TypeAccess,
  ): Promise<Map<string, string[]>> {
    const scoped = linked.filter((node) => access.get(node.docType));
    if (!scoped.length || !reader.branchesOf) return new Map();
    return reader.branchesOf(scoped);
  }
}

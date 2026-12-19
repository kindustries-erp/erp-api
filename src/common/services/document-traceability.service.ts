import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  RbacAccessService,
  ErpResource,
  ErpAction,
} from '@/v2/core/platform/rbac';
import type {
  RawEdgeItem,
  RawNodeItem,
  TraceGraphState,
  TraceQueueItem,
} from './document-traceability-node.helper';
import {
  expandBankTransactionNode,
  expandInvoiceNode,
  expandPurchaseOrderNode,
  expandSalesOrderNode,
  fetchBankTransactionNode,
  fetchInvoiceNode,
} from './document-traceability-order.reader';
import {
  expandGarageCaseNode,
  expandInventoryItemNode,
  fetchGarageCaseNode,
  fetchInventoryItemNode,
} from './document-traceability-garage.reader';
import {
  TraceabilityEdgeDto,
  TraceabilityGraphDto,
  TraceabilityNodeDto,
  TraceabilityNodeType,
  TraceabilitySummaryDto,
} from '../dto/document-traceability.dto';

const MAX_DEPTH = 3; // PO -> Goods Receipt -> Invoice -> Bank Txn -> Journal Entry

const DOC_TYPE_RESOURCE_MAP: Partial<
  Record<TraceabilityNodeType, ErpResource>
> = {
  INVOICE: ErpResource.INVOICES,
  BANK_TXN: ErpResource.BANK_STATEMENTS,
  PURCHASE_ORDER: ErpResource.PURCHASE_ORDERS,
  SALES_ORDER: ErpResource.SALES_ORDERS,
  GOODS_RECEIPT: ErpResource.GOODS_RECEIPTS,
  GOODS_ISSUE: ErpResource.GOODS_ISSUES,
  INVENTORY_ITEM: ErpResource.INVENTORY_ITEMS,
  PRODUCTION_ORDER: ErpResource.PRODUCTION,
  BOM: ErpResource.BOM,
  JOURNAL_ENTRY: ErpResource.JOURNAL_ENTRIES,
  GARAGE_CASE: ErpResource.GARAGE,
};

@Injectable()
export class DocumentTraceabilityService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly rbacService: RbacAccessService,
  ) {}

  /**
   * Main entry point to get Traceability Graph starting from an Invoice
   */
  async getInvoiceTraceabilityGraph(
    invoiceId: string,
    user?: any,
  ): Promise<TraceabilityGraphDto> {
    return this.buildGraph('INVOICE', invoiceId, user);
  }

  /**
   * Main entry point to get Traceability Graph starting from a Bank Transaction / Cash Book Entry
   */
  async getBankTransactionTraceabilityGraph(
    transactionId: string,
    user?: any,
  ): Promise<TraceabilityGraphDto> {
    return this.buildGraph('BANK_TXN', transactionId, user);
  }

  /**
   * Main entry point to get Traceability Graph starting from a Garage Case / Quotation
   */
  async getGarageCaseTraceabilityGraph(
    caseId: string,
    user?: any,
  ): Promise<TraceabilityGraphDto> {
    return this.buildGraph('GARAGE_CASE', caseId, user);
  }

  /**
   * Main entry point to get Traceability Graph starting from an Inventory Item (SKU)
   */
  async getInventoryItemTraceabilityGraph(
    itemId: string,
    user?: any,
  ): Promise<TraceabilityGraphDto> {
    return this.buildGraph('INVENTORY_ITEM', itemId, user);
  }

  /**
   * Universal Multi-hop BFS Traceability Graph Builder
   */
  async buildGraph(
    rootType: TraceabilityNodeType,
    rootId: string,
    user?: any,
  ): Promise<TraceabilityGraphDto> {
    const rawNodesMap = new Map<string, RawNodeItem>();
    const rawEdgesMap = new Map<string, RawEdgeItem>();

    // 1. Fetch Root Document
    const rootDoc = await this.fetchRootNode(rootType, rootId);
    if (rootDoc) {
      rawNodesMap.set(rootDoc.id, { ...rootDoc, depth: 0 });
    }

    // 2. Discover Direct & Transitive Relationships (BFS Traversal)
    const state: TraceGraphState = {
      nodes: rawNodesMap,
      edges: rawEdgesMap,
      queue: [{ id: rootId, type: rootType, depth: 0 }],
      visited: new Set<string>([rootId]),
    };

    while (state.queue.length > 0) {
      const current = state.queue.shift()!;
      if (current.depth >= MAX_DEPTH) continue;
      await this.expandNodeByType(current, state);
    }

    // 3. Apply Multi-Tier RBAC & Data Sanitization on Nodes
    const nodes = await this.sanitizeNodesWithRbac(
      rawNodesMap,
      rootId,
      user?.sub || user?.id,
    );
    const edges: TraceabilityEdgeDto[] = Array.from(rawEdgesMap.values());

    // 4. Calculate Summary Statistics
    const summary = this.buildSummary(rawNodesMap, nodes, edges, rootId);

    return {
      rootId,
      rootType,
      nodes,
      edges,
      summary,
    };
  }

  private async fetchRootNode(
    rootType: TraceabilityNodeType,
    rootId: string,
  ): Promise<RawNodeItem | null> {
    if (rootType === 'INVOICE') {
      const inv = await fetchInvoiceNode(this.dataSource, rootId);
      if (!inv) throw new NotFoundException('Không tìm thấy hóa đơn');
      return inv;
    }
    if (rootType === 'BANK_TXN') {
      const txn = await fetchBankTransactionNode(this.dataSource, rootId);
      if (!txn)
        throw new NotFoundException('Không tìm thấy giao dịch ngân hàng');
      return txn;
    }
    if (rootType === 'GARAGE_CASE') {
      const c = await fetchGarageCaseNode(this.dataSource, rootId);
      if (!c)
        throw new NotFoundException(
          'Không tìm thấy phiếu dịch vụ / sổ báo giá',
        );
      return c;
    }
    if (rootType === 'INVENTORY_ITEM') {
      const item = await fetchInventoryItemNode(this.dataSource, rootId);
      if (!item) throw new NotFoundException('Không tìm thấy mặt hàng kho');
      return item;
    }
    return null;
  }

  private async expandNodeByType(
    current: TraceQueueItem,
    state: TraceGraphState,
  ): Promise<void> {
    switch (current.type) {
      case 'INVOICE':
        return expandInvoiceNode(
          this.dataSource,
          current.id,
          current.depth,
          state,
        );
      case 'BANK_TXN':
        return expandBankTransactionNode(
          this.dataSource,
          current.id,
          current.depth,
          state,
        );
      case 'PURCHASE_ORDER':
        return expandPurchaseOrderNode(
          this.dataSource,
          current.id,
          current.depth,
          state,
        );
      case 'SALES_ORDER':
        return expandSalesOrderNode(
          this.dataSource,
          current.id,
          current.depth,
          state,
        );
      case 'GARAGE_CASE':
        return expandGarageCaseNode(
          this.dataSource,
          current.id,
          current.depth,
          state,
        );
      case 'INVENTORY_ITEM':
        return expandInventoryItemNode(
          this.dataSource,
          current.id,
          current.depth,
          state,
        );
    }
  }

  private async sanitizeNodesWithRbac(
    rawNodesMap: Map<string, RawNodeItem>,
    rootId: string,
    userId?: string,
  ): Promise<TraceabilityNodeDto[]> {
    const permByDocType = new Map<string, boolean>();
    if (userId) {
      const docTypes = new Set<string>();
      for (const [nodeId, rawNode] of rawNodesMap.entries()) {
        if (nodeId !== rootId) docTypes.add(rawNode.docType);
      }
      await Promise.all(
        [...docTypes].map(async (docType) => {
          const allowed =
            docType === 'BANK_TXN'
              ? await this.rbacService.hasAnyPermission(userId, [
                  {
                    resource: ErpResource.BANK_STATEMENTS,
                    action: ErpAction.READ,
                  },
                  {
                    resource: ErpResource.CASH_STATEMENTS,
                    action: ErpAction.READ,
                  },
                ])
              : await this.rbacService.hasPermission(
                  userId,
                  this.getResourceForDocType(docType as TraceabilityNodeType),
                  ErpAction.READ,
                );
          permByDocType.set(docType, allowed);
        }),
      );
    }

    const nodes: TraceabilityNodeDto[] = [];
    for (const [nodeId, rawNode] of rawNodesMap.entries()) {
      const requiredResource = this.getResourceForDocType(rawNode.docType);
      const isCurrent = nodeId === rootId;
      const hasPerm =
        isCurrent || !userId || (permByDocType.get(rawNode.docType) ?? false);

      if (hasPerm) {
        nodes.push({
          id: rawNode.id,
          docType: rawNode.docType,
          docNo: rawNode.docNo,
          title: rawNode.title,
          date: rawNode.date,
          amount: rawNode.amount,
          netOffAmount: rawNode.netOffAmount,
          status: rawNode.status,
          statusVariant: rawNode.statusVariant,
          isCurrent,
          depth: rawNode.depth,
          partnerName: rawNode.partnerName,
          hasPermission: true,
          restricted: false,
          requiredResource,
          metadata: rawNode.metadata,
        });
      } else {
        nodes.push({
          id: rawNode.id,
          docType: rawNode.docType,
          docNo: '***',
          title: 'Chứng từ bảo mật',
          date: rawNode.date ? rawNode.date.slice(0, 7) : null,
          amount: null,
          netOffAmount: null,
          status: 'RESTRICTED',
          statusVariant: 'outline',
          isCurrent,
          depth: rawNode.depth,
          partnerName: null,
          hasPermission: false,
          restricted: true,
          requiredResource,
          metadata: {},
        });
      }
    }
    return nodes;
  }

  private buildSummary(
    rawNodesMap: Map<string, RawNodeItem>,
    nodes: TraceabilityNodeDto[],
    edges: TraceabilityEdgeDto[],
    rootId: string,
  ): TraceabilitySummaryDto {
    const totalAmount = rawNodesMap.get(rootId)?.amount || 0;
    let directCount = 0;
    let transitiveCount = 0;

    for (const node of nodes) {
      if (node.id === rootId) continue;
      if (node.depth === 1) directCount++;
      else transitiveCount++;
    }

    const totalNetOffAmount = edges
      .filter((e) => e.relationType === 'NET_OFF')
      .reduce((sum, e) => sum + Number(e.amount || 0), 0);

    return {
      totalAmount,
      totalNetOffAmount,
      matchRatio:
        totalAmount > 0
          ? Math.min(100, Math.round((totalNetOffAmount / totalAmount) * 100))
          : 0,
      directCount,
      transitiveCount,
    };
  }

  private getResourceForDocType(docType: TraceabilityNodeType): ErpResource {
    return DOC_TYPE_RESOURCE_MAP[docType] ?? ErpResource.SUPER_ADMIN;
  }
}

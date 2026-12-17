export type TraceabilityNodeType =
  | 'INVOICE'
  | 'BANK_TXN'
  | 'PURCHASE_ORDER'
  | 'SALES_ORDER'
  | 'GOODS_RECEIPT'
  | 'GOODS_ISSUE'
  | 'JOURNAL_ENTRY'
  | 'GARAGE_CASE'
  | 'INVENTORY_ITEM'
  | 'PRODUCTION_ORDER'
  | 'BOM';

export type TraceabilityRelationType =
  | 'NET_OFF'
  /** Dòng tiền V2 ↔ hóa đơn chỉ liên kết tra cứu (`cashflow_invoice_links`), không cấn trừ. */
  | 'CASHFLOW_LINK'
  | 'INVOICED_FROM'
  | 'EXPENSE_FOR'
  | 'RECEIPT_OF'
  | 'ISSUE_OF'
  | 'JOURNAL_POSTED'
  | 'REPLACES'
  | 'REPLACED_BY'
  | 'ADJUSTS'
  | 'ADJUSTED_BY'
  | 'CASE_ATTACHED'
  | 'MATERIAL_FOR'
  | 'OUTPUT_OF';

export interface TraceabilityNodeDto {
  id: string;
  docType: TraceabilityNodeType;
  docNo: string;
  title: string;
  date?: string | null;
  amount?: number | null;
  netOffAmount?: number | null;
  status?: string | null;
  statusVariant?: 'default' | 'secondary' | 'outline' | 'danger' | 'warning';
  isCurrent: boolean;
  depth: number;
  partnerName?: string | null;

  // RBAC Security Fields
  hasPermission: boolean;
  restricted: boolean;
  requiredResource: string;

  metadata?: Record<string, unknown>;
}

export interface TraceabilityEdgeDto {
  id: string;
  source: string;
  target: string;
  relationType: TraceabilityRelationType;
  label?: string | null;
  amount?: number | null;
  isTransitive: boolean;
}

export interface TraceabilitySummaryDto {
  totalAmount: number;
  totalNetOffAmount: number;
  matchRatio: number;
  directCount: number;
  transitiveCount: number;
}

export interface TraceabilityGraphDto {
  rootId: string;
  rootType: TraceabilityNodeType;
  nodes: TraceabilityNodeDto[];
  edges: TraceabilityEdgeDto[];
  summary: TraceabilitySummaryDto;
}

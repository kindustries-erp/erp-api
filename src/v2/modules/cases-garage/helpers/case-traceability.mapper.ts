import type {
  TraceabilityGraphDto,
  TraceabilityNodeDto,
} from '@/common/dto/document-traceability.dto';

/** Số của vụ việc theo cách tính v2, dùng để thay số trên nút vụ việc của sơ đồ. */
export interface CaseGraphFigures {
  totalAmountWithTax: number | null;
  paidAmount: number | null;
  outstandingAmount: number | null;
  revenue: number | null;
  cost: number | null;
  profit: number | null;
}

/** Các khóa tiền mà service sơ đồ dùng chung lấy từ dữ liệu KGara. */
const MONEY_KEYS = [
  'tienCoThue',
  'tienDaThanhToan',
  'tienConPhaiThanhToan',
  'doanhThu',
  'chiPhi',
  'loiNhuan',
] as const;

const withoutMoney = (
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> => {
  const rest = { ...metadata };
  for (const key of MONEY_KEYS) delete rest[key];
  return rest;
};

const rootNode = (
  node: TraceabilityNodeDto,
  figures: CaseGraphFigures,
): TraceabilityNodeDto => ({
  ...node,
  amount: figures.totalAmountWithTax ?? 0,
  metadata: {
    ...node.metadata,
    tienCoThue: figures.totalAmountWithTax ?? 0,
    tienDaThanhToan: figures.paidAmount ?? 0,
    tienConPhaiThanhToan: figures.outstandingAmount,
    doanhThu: figures.revenue,
    chiPhi: figures.cost,
    loiNhuan: figures.profit,
  },
});

/**
 * Thay số trên sơ đồ bằng số v2: nút gốc lấy số của vụ việc, nút vụ việc khác bỏ hẳn số tiền
 * (chưa tính lại theo v2 và chưa kiểm chi nhánh). Cạnh và nút chứng từ khác giữ nguyên.
 */
export function applyCaseFiguresToGraph(
  graph: TraceabilityGraphDto,
  figures: CaseGraphFigures,
): TraceabilityGraphDto {
  const total = figures.totalAmountWithTax ?? 0;
  return {
    ...graph,
    nodes: graph.nodes.map((node) => {
      if (node.id === graph.rootId) return rootNode(node, figures);
      if (node.docType !== 'GARAGE_CASE') return node;
      return { ...node, amount: null, metadata: withoutMoney(node.metadata) };
    }),
    summary: {
      ...graph.summary,
      totalAmount: total,
      matchRatio:
        total > 0
          ? Math.min(
              100,
              Math.round((graph.summary.totalNetOffAmount / total) * 100),
            )
          : 0,
    },
  };
}

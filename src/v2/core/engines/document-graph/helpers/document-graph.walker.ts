import type { TraceabilityEdgeDto } from '@/common/dto/document-traceability.dto';

import type {
  DocumentGraphReader,
  GraphNode,
} from '../contracts/document-graph.contract';

export const DOCUMENT_GRAPH_MAX_DEPTH = 3;

export interface WalkedGraph {
  nodes: Array<GraphNode & { depth: number }>;
  edges: TraceabilityEdgeDto[];
}

/**
 * Duyệt theo chiều rộng từ chứng từ gốc. Mỗi nút đọc một lần, cạnh trùng id giữ bản gặp trước,
 * cạnh thiếu một đầu thì bỏ. Trả null khi không có chứng từ gốc.
 */
export async function walkDocumentGraph(
  reader: DocumentGraphReader,
  rootId: string,
  maxDepth = DOCUMENT_GRAPH_MAX_DEPTH,
): Promise<WalkedGraph | null> {
  const root = await reader.root(rootId);
  if (!root) return null;
  const nodes = new Map([[root.id, { ...root, depth: 0 }]]);
  const edges = new Map<string, TraceabilityEdgeDto>();
  const queue = [...nodes.values()];

  for (let current = queue.shift(); current; current = queue.shift()) {
    const { depth } = current;
    if (depth >= maxDepth) continue;
    const found = await reader.expand(current);
    for (const node of found.nodes) {
      if (nodes.has(node.id)) continue;
      const next = { ...node, depth: depth + 1 };
      nodes.set(node.id, next);
      queue.push(next);
    }
    for (const edge of found.edges) {
      if (edges.has(edge.id)) continue;
      if (!nodes.has(edge.source) || !nodes.has(edge.target)) continue;
      edges.set(edge.id, {
        ...edge,
        isTransitive: edge.isTransitive ?? depth > 0,
      });
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

import type { TraceabilityEdgeDto } from '@/common/dto/document-traceability.dto';

import type {
  DocumentGraphReader,
  GraphExpansion,
  GraphNode,
} from '../contracts/document-graph.contract';

export const DOCUMENT_GRAPH_MAX_DEPTH = 3;

/** Số nút đọc cùng lúc, để một sơ đồ lớn không chiếm hết kết nối DB. */
export const DOCUMENT_GRAPH_CONCURRENCY = 4;

type DepthNode = GraphNode & { depth: number };

export interface WalkedGraph {
  nodes: DepthNode[];
  edges: TraceabilityEdgeDto[];
}

/** Đọc các nút cùng chặng, kết quả trả theo thứ tự nút. */
async function expandLayer(
  reader: DocumentGraphReader,
  layer: DepthNode[],
): Promise<GraphExpansion[]> {
  const found = new Array<GraphExpansion>(layer.length);
  let next = 0;
  const worker = async () => {
    while (next < layer.length) {
      const index = next++;
      found[index] = await reader.expand(layer[index]);
    }
  };
  await Promise.all(
    Array.from(
      { length: Math.min(DOCUMENT_GRAPH_CONCURRENCY, layer.length) },
      worker,
    ),
  );
  return found;
}

/**
 * Duyệt theo từng chặng từ chứng từ gốc. Mỗi nút đọc một lần, cạnh trùng id giữ bản gặp trước,
 * cạnh thiếu một đầu thì bỏ. Trả null khi không có chứng từ gốc.
 */
export async function walkDocumentGraph(
  reader: DocumentGraphReader,
  rootId: string,
  maxDepth = DOCUMENT_GRAPH_MAX_DEPTH,
): Promise<WalkedGraph | null> {
  const root = await reader.root(rootId);
  if (!root) return null;
  const start: DepthNode = { ...root, depth: 0 };
  const nodes = new Map([[start.id, start]]);
  const edges = new Map<string, TraceabilityEdgeDto>();

  let layer = [start];
  for (let depth = 0; depth < maxDepth && layer.length; depth++) {
    const nextLayer: DepthNode[] = [];
    for (const found of await expandLayer(reader, layer)) {
      for (const node of found.nodes) {
        if (nodes.has(node.id)) continue;
        const added = { ...node, depth: depth + 1 };
        nodes.set(node.id, added);
        nextLayer.push(added);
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
    layer = nextLayer;
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

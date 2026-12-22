import type {
  TraceabilityEdgeDto,
  TraceabilityNodeDto,
} from '@/common/dto/document-traceability.dto';

/** Nút do bộ đọc trả về; độ sâu và quyền xem do lõi tính. */
export type GraphNode = Omit<
  TraceabilityNodeDto,
  'depth' | 'isCurrent' | 'hasPermission' | 'restricted' | 'requiredResource'
>;

/** Cạnh do bộ đọc trả về; bỏ trống `isTransitive` thì lõi tính theo chặng. */
export type GraphEdge = Omit<TraceabilityEdgeDto, 'isTransitive'> & {
  isTransitive?: boolean;
};

export interface GraphExpansion {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/**
 * Bộ đọc chứng từ của một nghiệp vụ. Người gọi phải kiểm quyền xem chứng từ gốc trước khi dựng sơ đồ.
 * Loại nút không có gì để đọc tiếp thì `expand` trả mảng rỗng.
 */
export interface DocumentGraphReader {
  root(id: string): Promise<GraphNode | null>;
  expand(node: GraphNode): Promise<GraphExpansion>;
}

export const EMPTY_EXPANSION: GraphExpansion = { nodes: [], edges: [] };

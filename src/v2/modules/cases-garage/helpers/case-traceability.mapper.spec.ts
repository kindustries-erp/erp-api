import type { TraceabilityGraphDto } from '@/common/dto/document-traceability.dto';
import { applyCaseFiguresToGraph } from './case-traceability.mapper';

const node = (id: string, docType: string) => ({
  id,
  docType,
  docNo: id,
  title: id,
  amount: 999,
  isCurrent: id === 'root',
  depth: id === 'root' ? 0 : 1,
  hasPermission: true,
  restricted: false,
  requiredResource: 'x',
  metadata: { bienSoXe: '51A', doanhThu: 999, loiNhuan: 999, chiPhi: 999 },
});

const graph = {
  rootId: 'root',
  rootType: 'GARAGE_CASE',
  nodes: [
    node('root', 'GARAGE_CASE'),
    node('other', 'GARAGE_CASE'),
    node('inv', 'INVOICE'),
  ],
  edges: [],
  summary: {
    totalAmount: 999,
    totalNetOffAmount: 250,
    matchRatio: 25,
    directCount: 2,
    transitiveCount: 0,
  },
} as unknown as TraceabilityGraphDto;

const figures = {
  totalAmountWithTax: 1000,
  paidAmount: 400,
  outstandingAmount: 600,
  revenue: null,
  cost: null,
  profit: null,
};

describe('applyCaseFiguresToGraph', () => {
  it('nút gốc lấy số v2, kể cả doanh thu chi phí lãi để trống', () => {
    const [root] = applyCaseFiguresToGraph(graph, figures).nodes;
    expect(root.amount).toBe(1000);
    expect(root.metadata).toEqual({
      bienSoXe: '51A',
      tienCoThue: 1000,
      tienDaThanhToan: 400,
      tienConPhaiThanhToan: 600,
      doanhThu: null,
      chiPhi: null,
      loiNhuan: null,
    });
  });

  it('bỏ số tiền ở nút vụ việc khác, giữ nguyên nút chứng từ', () => {
    const [, other, invoice] = applyCaseFiguresToGraph(graph, figures).nodes;
    expect(other.amount).toBeNull();
    expect(other.metadata).toEqual({ bienSoXe: '51A' });
    expect(invoice).toBe(graph.nodes[2]);
  });

  it('tính lại tổng và tỷ lệ khớp, chặn trần 100 và tổng bằng 0', () => {
    expect(applyCaseFiguresToGraph(graph, figures).summary).toMatchObject({
      totalAmount: 1000,
      matchRatio: 25,
      directCount: 2,
    });
    const ratio = (totalAmountWithTax: number | null) =>
      applyCaseFiguresToGraph(graph, { ...figures, totalAmountWithTax }).summary
        .matchRatio;
    expect(ratio(100)).toBe(100);
    expect(ratio(null)).toBe(0);
  });
});

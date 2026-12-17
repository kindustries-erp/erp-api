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

  it('gắn breakdown phải thu KH/BH, phải trả, chiết khấu và bảo hiểm từ số V2 lên nút gốc', () => {
    const [root] = applyCaseFiguresToGraph(graph, {
      ...figures,
      licensePlate: '51K-999.99',
      customerReceivableAmount: 300,
      insurerReceivableAmount: 700,
      unassignedCommissionAmount: 0,
      payableAmount: 550,
      paidOutAmount: 200,
      remainingPayable: 350,
      generalCommissionAmount: 50,
      quoteDetail: {
        discountRate: 5,
        discountAmount: 100,
        isInsuranceVehicle: true,
        deductibleAmount: 50,
        penaltyAmount: 20,
        insurerCommissionAmount: 30,
        brokerCommissionAmount: 10,
      },
    }).nodes;

    expect(root.metadata).toMatchObject({
      bienSoXe: '51K-999.99',
      khachHangPhaiTra: 300,
      baoHiemPhaiTra: 700,
      tongPhaiTra: 550,
      daChi: 200,
      conPhaiTra: 350,
      hoaHongChung: 50,
      chietKhau: 100,
      tyLeChietKhau: 5,
      xeLamBaoHiem: true,
      tienKhauTruBh: 50,
      tienCheTaiBh: 20,
      hoaHongBaoHiem: 30,
      hoaHongMoiGioi: 10,
    });
  });
});

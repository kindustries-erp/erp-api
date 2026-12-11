import type {
  TraceabilityGraphDto,
  TraceabilityNodeDto,
} from '@/common/dto/document-traceability.dto';

/** Số của vụ việc theo cách tính v2, dùng để thay số trên nút vụ việc của sơ đồ. */
export interface CaseGraphFigures {
  licensePlate?: string | null;
  totalAmountWithTax: number | null;
  paidAmount: number | null;
  outstandingAmount: number | null;
  customerReceivableAmount?: number | null;
  insurerReceivableAmount?: number | null;
  unassignedCommissionAmount?: number | null;
  payableAmount?: number | null;
  paidOutAmount?: number | null;
  remainingPayable?: number | null;
  generalCommissionAmount?: number | null;
  revenue: number | null;
  cost: number | null;
  profit: number | null;
  quoteDetail?: {
    discountRate?: number | null;
    discountAmount?: number | null;
    isInsuranceVehicle?: boolean | null;
    deductibleAmount?: number | null;
    penaltyAmount?: number | null;
    insurerCommissionAmount?: number | null;
    brokerCommissionAmount?: number | null;
  } | null;
}

/** Các khóa tiền mà service sơ đồ dùng chung lấy từ dữ liệu KGara. */
const MONEY_KEYS = [
  'tienCoThue',
  'tienDaThanhToan',
  'tienConPhaiThanhToan',
  'khachHangPhaiTra',
  'baoHiemPhaiTra',
  'chuaPhanBen',
  'tongPhaiTra',
  'daChi',
  'conPhaiTra',
  'doanhThu',
  'chiPhi',
  'loiNhuan',
  'chietKhau',
  'tyLeChietKhau',
  'tienKhauTruBh',
  'tienCheTaiBh',
  'hoaHongBaoHiem',
  'hoaHongMoiGioi',
  'hoaHongChung',
] as const;

const withoutMoney = (
  metadata: Record<string, unknown> | undefined,
): Record<string, unknown> => {
  const rest = { ...metadata };
  for (const key of MONEY_KEYS) delete rest[key];
  return rest;
};

const definedEntries = (obj: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined),
  );

const rootNode = (
  node: TraceabilityNodeDto,
  figures: CaseGraphFigures,
): TraceabilityNodeDto => {
  const q = figures.quoteDetail;
  const extra = definedEntries({
    bienSoXe:
      figures.licensePlate !== undefined
        ? figures.licensePlate
        : node.metadata?.bienSoXe,
    khachHangPhaiTra: figures.customerReceivableAmount,
    baoHiemPhaiTra: figures.insurerReceivableAmount,
    chuaPhanBen: figures.unassignedCommissionAmount,
    tongPhaiTra: figures.payableAmount,
    daChi: figures.paidOutAmount,
    conPhaiTra: figures.remainingPayable,
    hoaHongChung: figures.generalCommissionAmount,
    chietKhau: q?.discountAmount,
    tyLeChietKhau: q?.discountRate,
    xeLamBaoHiem: q?.isInsuranceVehicle,
    tienKhauTruBh: q?.deductibleAmount,
    tienCheTaiBh: q?.penaltyAmount,
    hoaHongBaoHiem: q?.insurerCommissionAmount,
    hoaHongMoiGioi: q?.brokerCommissionAmount,
  });

  return {
    ...node,
    amount: figures.totalAmountWithTax ?? 0,
    metadata: {
      ...node.metadata,
      ...extra,
      tienCoThue: figures.totalAmountWithTax ?? 0,
      tienDaThanhToan: figures.paidAmount ?? 0,
      tienConPhaiThanhToan: figures.outstandingAmount,
      doanhThu: figures.revenue,
      chiPhi: figures.cost,
      loiNhuan: figures.profit,
    },
  };
};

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

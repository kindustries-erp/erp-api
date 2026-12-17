import type { KgaraCommissions } from '@/kgara-api-core/utils/kgara-commission.util';
import type {
  TraceabilityNodeType,
  TraceabilityRelationType,
} from '../dto/document-traceability.dto';

export interface RawNodeItem {
  id: string;
  docType: TraceabilityNodeType;
  docNo: string;
  title: string;
  date?: string | null;
  amount?: number | null;
  netOffAmount?: number | null;
  status?: string | null;
  statusVariant?: 'default' | 'secondary' | 'outline' | 'danger' | 'warning';
  partnerName?: string | null;
  depth: number;
  metadata?: Record<string, unknown>;
}

export interface RawEdgeItem {
  id: string;
  source: string;
  target: string;
  relationType: TraceabilityRelationType;
  label?: string | null;
  amount?: number | null;
  isTransitive: boolean;
}

export interface TraceQueueItem {
  id: string;
  type: TraceabilityNodeType;
  depth: number;
}

export interface TraceGraphState {
  nodes: Map<string, RawNodeItem>;
  edges: Map<string, RawEdgeItem>;
  queue: TraceQueueItem[];
  visited: Set<string>;
}

/** Đưa node mới vào hàng đợi BFS nếu chưa được duyệt qua. */
export function enqueueTraceNode(
  state: TraceGraphState,
  item: TraceQueueItem,
): void {
  if (state.visited.has(item.id)) return;
  state.visited.add(item.id);
  state.queue.push(item);
}

/** Thêm cạnh vào đồ thị nếu chưa tồn tại để tránh trùng edgeId. */
export function addTraceEdge(state: TraceGraphState, edge: RawEdgeItem): void {
  if (!state.edges.has(edge.id)) {
    state.edges.set(edge.id, edge);
  }
}

type Row = Record<string, unknown>;

const cleanText = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Chuẩn hóa partnerName và metadata tài chính/thuế cho node INVOICE dùng chung mọi nhánh expand. */
export function buildInvoiceTraceNodeFields(
  r: Row,
  titlePrefix?: string,
): {
  title: string;
  partnerName: string | null;
  amount: number;
  metadata: Record<string, unknown>;
} {
  const dirLabel = r.direction === 'IN' ? 'đầu vào' : 'đầu ra';
  const serial = cleanText(r.serial_no);
  const basePrefix = titlePrefix
    ? `${titlePrefix} ${dirLabel}`
    : `HĐ ${dirLabel}`;
  const title = `${basePrefix} ${serial ? `(${serial})` : ''}`.trim();
  const partnerName =
    r.direction === 'IN'
      ? cleanText(r.seller_name)
      : (cleanText(r.buyer_name) ?? cleanText(r.buyer_personal_name));

  return {
    title,
    partnerName,
    amount: r.total_amount ? Number(r.total_amount) : 0,
    metadata: {
      direction: r.direction,
      serialNo: r.serial_no ?? null,
      description: cleanText(r.description),
      preVatAmount: toNum(r.pre_vat_amount),
      vatRate: toNum(r.vat_rate),
      vatAmount: toNum(r.vat_amount),
      discountAmount: toNum(r.discount_amount),
      purchaseOrderId: r.purchase_order_id ?? null,
      salesOrderId: r.sales_order_id ?? null,
      journalEntryId: r.journal_entry_id ?? null,
      taxInvoiceStatus: r.tax_invoice_status ?? null,
      relatedInvoiceNo: r.related_invoice_no ?? null,
      relatedSerialNo: r.related_serial_no ?? null,
    },
  };
}

/** Bóc tách breakdown phải thu/phải trả, chiết khấu và bảo hiểm từ bảng `kgara_cases` + `raw_data`. */
export function buildGarageCaseMetadata(input: {
  row: Row;
  revenue: number | null;
  cost: number | null;
  profit: number | null;
  kgaraCommissions: KgaraCommissions;
}): Record<string, unknown> {
  const { row: r, revenue, cost, profit, kgaraCommissions } = input;
  const raw =
    r.raw_data && typeof r.raw_data === 'object' ? (r.raw_data as Row) : {};
  const totalWithTax = toNum(r.tien_co_thue) ?? 0;
  const isInsuranceVehicle = raw.XeLamBaoHiem === true;
  const statedInsurer = toNum(raw.TienThanhToanBH);
  const approvedInsurer = toNum(raw.TienBaoHiemDuyet) ?? 0;
  const insurerReceivable =
    statedInsurer ??
    (isInsuranceVehicle && approvedInsurer > 0 ? approvedInsurer : 0);
  const customerReceivable =
    toNum(raw.TienThanhToanKH) ??
    (raw.TongTienThanhToan != null || raw.TienCoThue != null
      ? isInsuranceVehicle
        ? Math.max(0, totalWithTax - insurerReceivable)
        : totalWithTax
      : null);
  const generalComm = kgaraCommissions.general ?? 0;
  const payableAmount = cost != null ? Math.max(0, cost - generalComm) : null;

  return {
    caseDbId: r.id,
    hdPhieuDichVuId: r.hd_phieu_dich_vu_id,
    grossProfitId: r.gross_profit_id,
    bienSoXe: cleanText(r.bien_so_xe),
    soChungTu: r.so_chung_tu,
    tinhTrangDichVu: r.tinh_trang_dich_vu,
    tienCoThue: totalWithTax,
    tienDaThanhToan: toNum(r.tien_da_thanh_toan) ?? 0,
    tienConPhaiThanhToan: toNum(r.tien_con_phai_thanh_toan) ?? 0,
    khachHangPhaiTra: customerReceivable,
    baoHiemPhaiTra:
      insurerReceivable > 0 || statedInsurer !== null
        ? insurerReceivable
        : null,
    tongPhaiTra: payableAmount,
    doanhThu: revenue,
    chiPhi: cost,
    loiNhuan: profit,
    chietKhau: toNum(raw.TienChietKhau),
    tyLeChietKhau: toNum(raw.TyLeChietKhau),
    xeLamBaoHiem: isInsuranceVehicle,
    tienKhauTruBh: toNum(raw.TienKhauTruBaoHiem),
    tienCheTaiBh: toNum(raw.TienChiPhiCheTai),
    hoaHongBaoHiem: toNum(raw.TienHoaHongBaoHiem),
    hoaHongMoiGioi: toNum(raw.TienHoaHongMoiGioi),
    hoaHongChung: generalComm > 0 ? generalComm : null,
    kgaraCommissions,
  };
}

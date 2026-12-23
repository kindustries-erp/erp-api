import type { EntityManager } from 'typeorm';
import type { EinvoiceDraftStatus } from '../entities/base-einvoice-draft.entity';
import type { SinvoiceDraftInput } from '../sinvoice.types';

/** Chứng từ nguồn của một thao tác. */
export interface EinvoiceDocumentRef {
  branchId: string | undefined;
  documentId: string;
}

/** Người mua và dòng hàng do module chứng từ dựng; core thêm mã giao dịch và mẫu/ký hiệu. */
export type EinvoiceDraftContent = Omit<SinvoiceDraftInput, 'transactionUuid'>;

/**
 * Module có chứng từ cần xuất hóa đơn cài hợp đồng này; `D` là chứng từ đã đọc. Dữ liệu thiếu hoặc không
 * hợp lệ thì ném `BadRequestException` với lý do hiện được cho người dùng.
 */
export interface EinvoiceDraftSource<D, R extends string = string> {
  readonly documentType: string;
  /** Đọc chứng từ theo chi nhánh, không có thì 404. `lock` = khóa ghi tới hết transaction. */
  load(m: EntityManager, ref: EinvoiceDocumentRef, lock: boolean): Promise<D>;
  describe(doc: D): { code: string; branchId: string | null };
  /** Bên mua tạo được nháp lúc này; rỗng khi chứng từ bị chặn. */
  availableRoles(doc: D): R[];
  /** Lý do cả chứng từ chưa tạo được nháp; `null` là tạo được. */
  blockedReason(doc: D): string | null;
  assertRoleAllowed(doc: D, role: R): void;
  /** Ký hiệu ngắn của bên mua trong mã giao dịch, ví dụ `KH`. */
  roleCode(role: R): string;
  /** Phần phải thu của bên mua trên chứng từ, để đối chiếu với tổng hóa đơn. */
  targetAmount(doc: D, role: R): number;
  buildContent(
    m: EntityManager,
    doc: D,
    role: R,
  ): Promise<EinvoiceDraftContent>;
  /** Dữ liệu chứng từ cần giữ cùng nháp (`extra_data`), cho nguồn không có bảng riêng. */
  snapshot?(doc: D): Record<string, unknown>;
}

/** Nội dung chính của một hóa đơn, đọc từ payload gửi Viettel. */
export interface EinvoiceSummary {
  buyerName: string | null;
  buyerTaxCode: string | null;
  buyerAddress: string | null;
  /** Số dòng hàng hóa, dịch vụ (không tính ghi chú và giảm trừ). */
  lineCount: number;
  /** Dòng giảm trừ, trước thuế; 0 khi không có. */
  deductionAmount: number;
  amountBeforeTax: number;
  taxAmount: number;
  totalAmountWithTax: number;
}

/** Hóa đơn sẽ tạo cho một người mua theo dữ liệu hiện tại của chứng từ. */
export interface EinvoiceProposal<R extends string = string> {
  buyerRole: R;
  /** Phần phải thu của bên này; khác tổng hóa đơn khi phải cộng thêm VAT. */
  caseAmount: number;
  /** `null` khi chứng từ còn thiếu hoặc lệch dữ liệu, lý do ở `error`. */
  summary: EinvoiceSummary | null;
  error: string | null;
}

export interface EinvoiceDraftResponse<R extends string = string> {
  id: string;
  buyerRole: R;
  status: EinvoiceDraftStatus;
  attempt: number;
  transactionUuid: string;
  supplierTaxCode: string;
  templateCode: string;
  invoiceSeries: string;
  totalAmountWithTax: number;
  /** Nội dung đã gửi Viettel. */
  summary: EinvoiceSummary | null;
  /** Chứng từ đã đổi so với nháp đã gửi; chỉ có ở danh sách, `null` khi không so được. */
  hasChanges: boolean | null;
  /** Trang nháp SInvoice đã lọc sẵn theo ngày tạo và MST; đã phát hành thì là trang chủ. */
  portalUrl: string;
  /** Mở thẳng màn hình sửa nháp trên SInvoice; `null` khi chưa tra được id hoặc không còn là nháp. */
  editUrl: string | null;
  invoiceNo: string | null;
  reservationCode: string | null;
  issuedAt: Date | null;
  errorMessage: string | null;
  createdAt: Date;
}

/** Hóa đơn Viettel đã xuất (nháp hoặc đã phát hành) của một bên mua, để hiện trên danh sách chứng từ. */
export interface EinvoiceExportedRef<R extends string = string> {
  buyerRole: R;
  status: EinvoiceDraftStatus.SENT | EinvoiceDraftStatus.ISSUED;
  invoiceNo: string | null;
  /** Link mở hóa đơn trên SInvoice. */
  url: string;
}

export interface EinvoiceDraftsResponse<R extends string = string> {
  items: EinvoiceDraftResponse<R>[];
  extraData: {
    /** Người mua còn tạo được nháp. */
    availableRoles: R[];
    /** Nội dung sẽ xuất của từng bên trong `availableRoles`. */
    proposals: EinvoiceProposal<R>[];
    /** Lý do cả chứng từ chưa tạo được nháp; `null` là tạo được. */
    blockedReason: string | null;
    /** Trang SInvoice (Viettel không có link riêng từng nháp). */
    portalUrl: string;
  };
}

export interface EinvoiceDraftCreateResponse<R extends string = string> {
  /** `false` khi đã có nháp: trả nháp cũ, không gửi lại Viettel. */
  created: boolean;
  draft: EinvoiceDraftResponse<R>;
}

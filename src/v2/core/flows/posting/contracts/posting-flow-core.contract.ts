/**
 * Hợp đồng lõi hạch toán: chứng từ nguồn + quy tắc → bút toán chờ duyệt. Lõi không biết bảng nào;
 * module con cắm adapter nguồn, quy tắc và sổ. Số tiền tính bằng đồng, tối đa 2 số lẻ.
 */
import type { EntityManager } from 'typeorm';

export const POSTING_SCOPES = ['INVOICE', 'CASHFLOW', 'STOCK'] as const;
export type PostingScope = (typeof POSTING_SCOPES)[number];

/**
 * Nhóm chứng từ hạch toán theo quy tắc. Nhóm kho (`STOCK`: nhập, xuất, điều chỉnh và phiếu dịch vụ) có adapter
 * dựng sẵn dòng bút toán nên không có quy tắc.
 */
export const POSTING_RULE_SCOPES = ['INVOICE', 'CASHFLOW'] as const;
export type PostingRuleScope = (typeof POSTING_RULE_SCOPES)[number];

export const POSTING_DIRECTIONS = ['IN', 'OUT'] as const;
export type PostingDirection = (typeof POSTING_DIRECTIONS)[number];

export const RULE_SIDES = ['DEBIT', 'CREDIT'] as const;
export type RuleSide = (typeof RULE_SIDES)[number];

/** `FIXED`: tài khoản ghi trên quy tắc; `MONEY`: tài khoản tiền của chứng từ. */
export const ACCOUNT_SOURCES = ['FIXED', 'MONEY'] as const;
export type AccountSource = (typeof ACCOUNT_SOURCES)[number];

export const AMOUNT_BASES = ['TOTAL', 'PRE_VAT', 'VAT'] as const;
export type AmountBase = (typeof AMOUNT_BASES)[number];

/** Cột `source_type` của sổ nhật ký là varchar(20): tên nguồn mới không dài quá 20 ký tự. */
export const JOURNAL_SOURCE_TYPES = [
  'INVOICE',
  'BANK',
  'CASH',
  'MANUAL',
  'STOCK_ISSUE',
  'GOODS_RECEIPT',
  'STOCK_RECEIPT',
  'STOCK_ADJUSTMENT',
  'STOCK_TRANSFER',
  'RECEIPT_NO_INVOICE',
  'SERVICE_CASE',
  'PURCHASE_ACCEPTANCE',
  'GARAGE_PAYMENT',
  'ASSET_RECEIPT',
  'ASSET_DEPRECIATION',
  'ASSET_MOVEMENT',
  'PAYROLL_RUN',
] as const;
export type JournalSourceType = (typeof JOURNAL_SOURCE_TYPES)[number];

/** Loại nguồn → nhóm chứng từ có cổng nguồn. `MANUAL` không có chứng từ nguồn. */
export const POSTING_SCOPE_OF_SOURCE: Record<
  JournalSourceType,
  PostingScope | null
> = {
  INVOICE: 'INVOICE',
  BANK: 'CASHFLOW',
  CASH: 'CASHFLOW',
  STOCK_ISSUE: 'STOCK',
  GOODS_RECEIPT: 'STOCK',
  STOCK_RECEIPT: 'STOCK',
  STOCK_ADJUSTMENT: 'STOCK',
  STOCK_TRANSFER: 'STOCK',
  RECEIPT_NO_INVOICE: 'STOCK',
  SERVICE_CASE: 'STOCK',
  // Mua hàng Garage không qua kho và phiếu chi theo đơn mua: cùng nhóm tự sinh bút toán với kho.
  PURCHASE_ACCEPTANCE: 'STOCK',
  GARAGE_PAYMENT: 'STOCK',
  // Tài sản và CCDC: ghi tăng, khấu hao và phân bổ, điều chuyển và thanh lý cũng tự sinh bút toán.
  ASSET_RECEIPT: 'STOCK',
  ASSET_DEPRECIATION: 'STOCK',
  ASSET_MOVEMENT: 'STOCK',
  // Kỳ lương đã chốt: cũng tự sinh bút toán chờ duyệt.
  PAYROLL_RUN: 'STOCK',
  MANUAL: null,
};

/** Loại nguồn dùng để nạp chứng từ theo id của một nhóm (cổng dòng tiền tự trả đúng `BANK`/`CASH`). */
export const POSTING_LOAD_SOURCE_TYPE: Record<PostingScope, JournalSourceType> =
  {
    INVOICE: 'INVOICE',
    CASHFLOW: 'BANK',
    STOCK: 'STOCK_ISSUE',
  };

export const JOURNAL_STATUSES = [
  'PENDING',
  'POSTED',
  'REJECTED',
  'CANCELLED',
] as const;
export type JournalStatus = (typeof JOURNAL_STATUSES)[number];

export const JOURNAL_ORIGINS = ['AUTO', 'MANUAL'] as const;
export type JournalOrigin = (typeof JOURNAL_ORIGINS)[number];

/** Mã của quy tắc dùng khi chứng từ chưa phân loại hoặc phân loại chưa có quy tắc. */
export const DEFAULT_RULE_CODE = '*';

export type PostingWarningCode =
  | 'NO_RULE'
  | 'FALLBACK_RULE'
  | 'TEMP_ACCOUNT'
  /** Tài khoản đã tách nhưng thiếu chi nhánh, cờ hóa đơn hoặc tài khoản con. */
  | 'CHILD_ACCOUNT_MISSING'
  /** Mã hàng (hoặc nhóm hàng) chưa cấu hình tài khoản kho hay giá vốn. */
  | 'ITEM_ACCOUNT_MISSING'
  /** Dòng nằm ở tài khoản tổng hợp (có tài khoản chi tiết). */
  | 'PARENT_ACCOUNT'
  /** Chi nhánh trên hóa đơn khác chi nhánh của hàng trong hóa đơn. */
  | 'BRANCH_MISMATCH'
  /** Hóa đơn bù phiếu nhập không hóa đơn của nhà cung cấp khác bên xuất hóa đơn. */
  | 'OFFSET_SUPPLIER_MISMATCH'
  /** Tiền dòng hóa đơn thấp hơn giá trị phiếu nhập được bù; phần chênh kế toán xử lý tay. */
  | 'OFFSET_BELOW_RECEIPT'
  /** Hàng được hóa đơn bù đã xuất kho trước khi có hóa đơn: phần đó chuyển giữa hai sổ, không chuyển ngăn kho. */
  | 'OFFSET_ISSUED'
  /** Đơn mua của phiếu nhập được bù đã có phiếu chi: công nợ đã trả nằm ở sổ không hóa đơn, kế toán tự chuyển. */
  | 'OFFSET_RECEIPT_PAID'
  /** Đơn giá hóa đơn mua khác đơn giá phiếu nhập: phần chênh nằm lại trên TK treo chờ hóa đơn. */
  | 'ACCRUAL_PRICE_DIFF'
  /** Tiền trước thuế của hóa đơn khác giá trị đơn mua tài sản: giá gốc trên thẻ cần kế toán điều chỉnh. */
  | 'ASSET_PRICE_DIFF';

/** Cờ hóa đơn (phần `Y` của mã tài khoản con): 1 có hóa đơn, 0 không hóa đơn. */
export type PostingInvoiceFlag = 0 | 1;

export interface PostingRuleLine {
  side: RuleSide;
  accountSource: AccountSource;
  accountId: string | null;
  amountBase: AmountBase;
}

export interface PostingRule {
  id: string;
  direction: PostingDirection;
  classificationCode: string;
  lines: PostingRuleLine[];
}

/** Phần tiền của chứng từ đã cấn vào công nợ (131/331). */
export interface PostingSettlement {
  accountId: string;
  amount: number;
  description: string;
  /** Mặc định 1: phần cấn vào hóa đơn luôn là giao dịch có hóa đơn. */
  invoiceFlag?: PostingInvoiceFlag;
}

/**
 * Dòng bút toán do adapter dựng sẵn (kho: tài khoản theo từng mã hàng, không qua quy tắc).
 * `accountId` null: chưa xác định được tài khoản, lõi thay bằng tài khoản tạm nên chưa duyệt được.
 */
export interface PostingPrebuiltLine {
  side: RuleSide;
  accountId: string | null;
  amount: number;
  /** Bỏ trống thì dùng diễn giải của chứng từ. */
  description?: string;
  /** Cờ hóa đơn riêng của dòng; bỏ trống thì theo chứng từ. */
  invoiceFlag?: PostingInvoiceFlag;
  /** Đối tượng riêng của dòng công nợ khi khác đối tượng của chứng từ; bỏ trống thì theo chứng từ. */
  partnerId?: string | null;
  /** Chi nhánh của dòng, chỉ dùng khi nguồn khai `linesCarryBranch`. */
  branchId?: string;
}

/**
 * Chi nhánh và cờ hóa đơn ghim cho một tài khoản gốc của bút toán, không theo chứng từ.
 * Dòng tiền: vế tiền nằm ở chi nhánh và Loại sổ của sổ quỹ / TK ngân hàng, kể cả khi vế đối ứng chia nhiều chi nhánh.
 */
export interface PostingPinnedDimension {
  accountId: string;
  branchId: string;
  invoiceFlag: PostingInvoiceFlag;
}

/** Phần tiền trước thuế của hóa đơn có tài khoản riêng (dòng đã ghép mã hàng). */
export interface PostingItemLine {
  /** null: mã hàng chưa có tài khoản, phần này theo quy tắc của hóa đơn. */
  accountId: string | null;
  amount: number;
}

export interface PostingSource {
  sourceType: JournalSourceType;
  sourceId: string;
  scope: PostingScope;
  direction: PostingDirection;
  classificationCode: string | null;
  total: number;
  preVat: number;
  vat: number;
  moneyAccountId: string | null;
  settlements: PostingSettlement[];
  /** Ngày hạch toán `YYYY-MM-DD`. */
  date: string;
  documentDate: string | null;
  description: string;
  subjectName: string | null;
  /** Đối tượng của chứng từ trong danh mục đối tác gốc; dòng 131/331 của bút toán ghi theo. */
  partnerId?: string | null;
  reference: string | null;
  branchIds: string[];
  /**
   * Mỗi dòng đã mang chi nhánh riêng (điều chuyển giữa hai chi nhánh): sổ giữ nguyên, không chia đều dòng
   * theo `branchIds`.
   */
  linesCarryBranch?: boolean;
  /**
   * Chứng từ có hóa đơn (1) hay không (0). `null`/bỏ trống: chưa xác định;
   * dính tài khoản đã tách thì bút toán nhận cảnh báo `CHILD_ACCOUNT_MISSING`.
   */
  invoiceFlag?: PostingInvoiceFlag | null;
  /** Có thì lõi dùng thẳng các dòng này, không tra quy tắc và không xét `settlements`. */
  lines?: PostingPrebuiltLine[];
  /**
   * Dòng ghi thêm sau các dòng của quy tắc; phải tự cân Nợ Có. Ví dụ hóa đơn mua về sau chuyển phần
   * đã ghi lúc nhận hàng từ sổ không hóa đơn sang sổ có hóa đơn. Không dùng cùng `lines`.
   */
  extraLines?: PostingPrebuiltLine[];
  /**
   * Tách vế giá trị hàng của quy tắc (mua: Nợ, bán: Có, không gồm thuế) theo tài khoản của từng mã hàng;
   * phần còn lại giữ tài khoản của quy tắc.
   */
  itemLines?: PostingItemLine[];
  /** Dòng của các tài khoản này nhận chi nhánh và cờ hóa đơn ghim sẵn thay vì theo chứng từ. */
  pinnedDimensions?: PostingPinnedDimension[];
  /**
   * Có thì sổ cân từng (chi nhánh, Y) qua TK "Chuyển giữa sổ" này (`balanceBooks`).
   * Chỉ nguồn có vế ghim (dòng tiền) đặt; nguồn khác giữ nguyên dòng.
   */
  bookTransferAccountId?: string | null;
  /** Cảnh báo adapter phát hiện khi dựng dòng (ví dụ `ITEM_ACCOUNT_MISSING`). */
  warnings?: PostingWarningCode[];
}

/** Tài khoản tạm khi thiếu quy tắc: hạch toán vẫn hiện trên nhật ký nhưng chưa duyệt được. */
export interface PostingDefaults {
  tempPurchaseId: string;
  tempSaleId: string;
  tempCashId: string;
  receivableId: string;
  payableId: string;
  /** Mọi tài khoản tạm `T000x`. */
  tempAccountIds: string[];
  /** Tài khoản gốc đã tách theo chi nhánh và hóa đơn: không hạch toán thẳng. */
  splitAccountIds?: string[];
  /** TK trung gian "Chuyển giữa sổ" (`1388`) cân từng (chi nhánh, Y); null khi danh mục chưa có. */
  bookTransferId?: string | null;
  /** TK treo hàng mua chờ hóa đơn (`335` hoặc TK chọn ở hồ sơ công ty); null khi danh mục chưa có. */
  purchaseAccrualId?: string | null;
  /** TK treo doanh thu chờ xuất hóa đơn (`3387` hoặc TK chọn ở hồ sơ công ty); null khi danh mục chưa có. */
  saleAccrualId?: string | null;
  /** Tài khoản tổng hợp, có tài khoản chi tiết đang dùng: phải hạch toán vào tài khoản chi tiết. */
  parentAccountIds?: string[];
}

export interface PostingLine {
  accountId: string;
  debit: number;
  credit: number;
  description: string;
  branchId?: string | null;
  invoiceFlag?: number | null;
  /** Chỉ có khi dòng mang đối tượng khác đối tượng của bút toán. */
  partnerId?: string | null;
}

export interface PostingDraft {
  lines: PostingLine[];
  warnings: PostingWarningCode[];
  fingerprint: string;
  /**
   * Phần của một sổ do `PostingJournalPort.partition` trả về: dòng đã chia chi nhánh, ghim và cân sổ,
   * cổng ghi không xử lý lại. `invoiceFlag` là sổ của bút toán (null khi chưa tách được).
   */
  booked?: boolean;
  invoiceFlag?: PostingInvoiceFlag | null;
}

/** Bút toán đã lưu của một nguồn, đủ để điều phối quyết định bước tiếp theo. */
export interface PostingEntryRecord {
  id: string;
  sourceType: JournalSourceType;
  sourceId: string | null;
  status: JournalStatus;
  manuallyEdited: boolean;
  isStale: boolean;
  fingerprint: string | null;
  /** Sổ của bút toán; null khi chưa rõ hoặc bút toán cũ còn trộn hai sổ. */
  invoiceFlag: number | null;
  lines: PostingLine[];
}

export interface PostingSyncRange {
  dateFrom: string;
  dateTo: string;
  ids?: string[];
}

export interface PostingSourcePort {
  readonly scope: PostingScope;
  find(
    manager: EntityManager,
    range: PostingSyncRange,
    limit: number,
  ): Promise<PostingSource[]>;
  /** `null` khi chứng từ không còn hiệu lực. */
  load(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<PostingSource | null>;
}

export interface PostingRulePort {
  rules(manager: EntityManager, scope: PostingScope): Promise<PostingRule[]>;
  defaults(manager: EntityManager): Promise<PostingDefaults>;
}

/** Sổ nhật ký. Mọi ghi nằm ở module sổ. */
export interface PostingJournalPort {
  /**
   * Bút toán mới nhất của nguồn (mọi trạng thái), khóa để ghi. Truyền `book` (kể cả null) thì chỉ xét
   * bút toán của sổ đó; bỏ trống thì xét mọi sổ.
   */
  findLatest(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
    book?: number | null,
  ): Promise<PostingEntryRecord | null>;
  /** Mọi bút toán còn sống (`PENDING`, `POSTED`) của nguồn, mỗi sổ một bút toán, khóa để ghi. */
  findLive(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<PostingEntryRecord[]>;
  /**
   * Chia dòng của nguồn thành từng sổ (mỗi phần một bút toán). `bookTransferId` là tài khoản
   * "Chuyển giữa sổ" dùng khi nguồn không tự khai mà dòng lại nằm ở hai sổ.
   */
  partition(
    source: PostingSource,
    draft: PostingDraft,
    bookTransferId: string | null,
  ): PostingDraft[];
  /** Bỏ bút toán chờ duyệt không còn ứng với sổ nào của nguồn. */
  discard(manager: EntityManager, id: string): Promise<void>;
  lockById(manager: EntityManager, id: string): Promise<PostingEntryRecord>;
  /**
   * Bút toán `id` (đứng đầu) và các bút toán còn sống khác của cùng chứng từ, khóa để ghi.
   * Bút toán không gắn chứng từ thì chỉ có chính nó.
   */
  findPair(manager: EntityManager, id: string): Promise<PostingEntryRecord[]>;
  createPending(
    manager: EntityManager,
    source: PostingSource,
    draft: PostingDraft,
    actorId: string | null,
  ): Promise<string>;
  /** `false` khi nội dung không đổi. */
  replacePending(
    manager: EntityManager,
    id: string,
    source: PostingSource,
    draft: PostingDraft,
  ): Promise<boolean>;
  setStale(manager: EntityManager, id: string, stale: boolean): Promise<void>;
  /** Cấp số chứng từ và chuyển `POSTED`. Trả số. */
  approve(
    manager: EntityManager,
    id: string,
    actorId: string | null,
  ): Promise<string>;
  reject(
    manager: EntityManager,
    id: string,
    actorId: string | null,
    reason: string | null,
  ): Promise<void>;
  cancel(
    manager: EntityManager,
    id: string,
    actorId: string | null,
    reason: string | null,
  ): Promise<void>;
}

export interface PostingSyncResult {
  created: number;
  updated: number;
  unchanged: number;
  stale: number;
  skippedRejected: number;
  /** Số bút toán tạo/cập nhật trong lượt này đang thiếu quy tắc. */
  missingRules: number;
}

export interface PostingApproveResult {
  id: string;
  ok: boolean;
  /** Số chứng từ được cấp; null khi không duyệt được (lý do nằm trong `issues`). */
  entryNo: string | null;
}

export interface PostingStatusResult {
  id: string;
  status: JournalStatus;
}

/** Mã trong `FlowResult.issues` của hạch toán. */
export type PostingIssueCode =
  | 'INVALID_RANGE'
  | 'TOO_MANY_SOURCES'
  | 'UNSUPPORTED_SCOPE'
  | 'NOT_PENDING'
  | 'NOT_POSTED'
  | 'UNBALANCED'
  | 'TEMP_ACCOUNT'
  | 'CHILD_ACCOUNT_MISSING'
  | 'PARENT_ACCOUNT'
  | 'SOURCE_INACTIVE'
  | 'SOURCE_CHANGED'
  /** Bút toán cặp ở sổ còn lại đã ghi sổ. */
  | 'PAIR_POSTED'
  | 'ITEM_FAILED';

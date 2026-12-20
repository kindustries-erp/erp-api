/**
 * Hợp đồng lõi hạch toán: chứng từ nguồn + quy tắc → bút toán chờ duyệt. Lõi không biết bảng nào;
 * module con cắm adapter nguồn, quy tắc và sổ. Số tiền tính bằng đồng, tối đa 2 số lẻ.
 */
import type { EntityManager } from 'typeorm';

export const POSTING_SCOPES = ['INVOICE', 'CASHFLOW', 'STOCK'] as const;
export type PostingScope = (typeof POSTING_SCOPES)[number];

/** Nhóm chứng từ hạch toán theo quy tắc. Kho (`STOCK`) lấy tài khoản từ mã hàng nên không có quy tắc. */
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

export const JOURNAL_SOURCE_TYPES = [
  'INVOICE',
  'BANK',
  'CASH',
  'MANUAL',
  'STOCK_ISSUE',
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
  | 'ITEM_ACCOUNT_MISSING';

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
  reference: string | null;
  branchIds: string[];
  /**
   * Chứng từ có hóa đơn (1) hay không (0). `null`/bỏ trống: chưa xác định;
   * dính tài khoản đã tách thì bút toán nhận cảnh báo `CHILD_ACCOUNT_MISSING`.
   */
  invoiceFlag?: PostingInvoiceFlag | null;
  /** Có thì lõi dùng thẳng các dòng này, không tra quy tắc và không xét `settlements`. */
  lines?: PostingPrebuiltLine[];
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
}

export interface PostingLine {
  accountId: string;
  debit: number;
  credit: number;
  description: string;
  branchId?: string | null;
  invoiceFlag?: number | null;
}

export interface PostingDraft {
  lines: PostingLine[];
  warnings: PostingWarningCode[];
  fingerprint: string;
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
  /** Bút toán mới nhất của nguồn (mọi trạng thái), khóa để ghi. */
  findLatest(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<PostingEntryRecord | null>;
  lockById(manager: EntityManager, id: string): Promise<PostingEntryRecord>;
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
  | 'SOURCE_INACTIVE'
  | 'SOURCE_CHANGED'
  | 'ITEM_FAILED';

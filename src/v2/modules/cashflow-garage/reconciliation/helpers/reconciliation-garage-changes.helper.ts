import { HttpException } from '@nestjs/common';

import {
  diffEntityRows,
  type ReconEntityChange,
  type ReconFields,
} from '@/v2/core/engines/reconciliation';

import { assertGarageVoucherRules } from '../../rules/cashflow-voucher.rules';
import type { ManagementRowForGarage } from '../../services/garage-voucher-management-link.service';
import {
  RECONCILIATION_GARAGE_CONFLICT_WARNING,
  RECONCILIATION_GARAGE_HINTS,
  reconciliationGarageUnlinkedWarning,
} from './reconciliation-garage-hints';
import type {
  ReconciliationGarageDraft,
  ReconciliationGarageRowError,
  ReconciliationGarageUploadedRow,
} from './reconciliation-garage-rows.helper';
import type {
  ReconciliationGarageCaseInfo,
  ReconciliationGarageExportSnapshot,
  ReconciliationGarageTexts,
} from './reconciliation-garage.types';

/** Loại thay đổi: của lõi, cộng gắn (ADD), đổi (CHANGE), gỡ (REMOVE) chứng từ của phiếu hoặc PDV có sẵn. */
export type ReconciliationGarageChangeKind =
  | ReconEntityChange['kind']
  | 'LINK_ADD'
  | 'LINK_CHANGE'
  | 'LINK_REMOVE';

/** Liên kết cũ mà LINK_CHANGE, LINK_REMOVE gỡ đi, đủ để kiểm còn nguyên lúc áp và gắn lại khi hoàn tác. */
export interface ReconciliationGaragePreviousLink {
  /** MANAGEMENT: dòng tiền đang gắn. */
  managementId?: string | null;
  /** INVOICE: hóa đơn đang gắn, các lần cấn vào khoản `debtId` và liên kết với phiếu. */
  invoiceId?: string | null;
  debtId?: string | null;
  allocations?: { id: string; amount: number }[];
  linkId?: string | null;
  linkType?: 'IN' | 'OUT' | null;
  note?: string | null;
  /** Sau khi áp: liên kết với phiếu dịch vụ cũng đã gỡ (hóa đơn không còn cấn vào khoản nào của phiếu). */
  unlinked?: boolean;
}

/** Đích của LINK_ADD: dòng tiền V2 (sao kê, sổ quỹ) cho phiếu, hoặc hóa đơn cho PDV. */
export type ReconciliationGarageLinkTarget = 'MANAGEMENT' | 'INVOICE';

/** Thay đổi đối chiếu PDV: thay đổi lõi + thông tin để hiển thị và áp dụng. */
export interface ReconciliationGarageChange extends Omit<
  ReconEntityChange,
  'kind'
> {
  kind: ReconciliationGarageChangeKind;
  /** LINK_CHANGE, LINK_REMOVE. */
  previous?: ReconciliationGaragePreviousLink | null;
  /** LINK_ADD: gắn vào đâu. */
  target?: ReconciliationGarageLinkTarget | null;
  /** LINK_ADD(INVOICE): hóa đơn sẽ gắn; `linkType` theo chiều hóa đơn. */
  invoiceId?: string | null;
  linkType?: 'IN' | 'OUT' | null;
  /** LINK_ADD(INVOICE): ghi chú của liên kết (cột Ghi chú sheet Hóa đơn). */
  invoiceNote?: string | null;
  /** LINK_ADD(INVOICE) từ sheet Đối soát: cấn vào khoản nợ này với số tiền `invoiceAmount`. */
  debtId?: string | null;
  invoiceAmount?: number | null;
  /** Sau khi áp dụng: các lần cấn hóa đơn đã tạo (để hoàn tác). */
  allocationIds?: string[];
  /** LINK_ADD(INVOICE) sau khi áp dụng: id liên kết đã tạo (để hoàn tác). */
  linkId?: string | null;
  caseCode: string;
  voucherCode: string | null;
  /** CREATE: phiếu sẽ tạo. */
  draft: ReconciliationGarageDraft | null;
  /** CREATE có mã dòng tiền, hoặc LINK_ADD(MANAGEMENT): id dòng tiền V2 sẽ gắn. */
  managementId: string | null;
  /** Trạng thái phiếu của PDV lúc xem trước; lúc áp dụng khác đi thì 409. */
  groupSignature: string;
  /** CREATE sau khi áp dụng: id phiếu đã tạo. LINK_ADD(MANAGEMENT): id phiếu có sẵn được gắn. */
  voucherId?: string | null;
  /**
   * Áp được nhưng kế toán phải tự chọn (mặc định không chọn, `conflict = true`).
   * Vd. phiếu mới có Mã dòng tiền không dùng được: tạo phiếu, không gắn sao kê.
   */
  warning?: ReconciliationGarageWarning | null;
}

export interface ReconciliationGarageWarning {
  message: string;
  hint: string;
}

/** Thay đổi về liên kết chứng từ. */
export const isLinkChange = (c: ReconciliationGarageChange) =>
  c.kind === 'LINK_ADD' || c.kind === 'LINK_CHANGE' || c.kind === 'LINK_REMOVE';
/** Có liên kết cũ phải gỡ. */
export const detachesLink = (c: ReconciliationGarageChange) =>
  c.kind === 'LINK_CHANGE' || c.kind === 'LINK_REMOVE';
/** Có liên kết mới phải gắn. */
export const attachesLink = (c: ReconciliationGarageChange) =>
  c.kind === 'LINK_ADD' || c.kind === 'LINK_CHANGE';

/** Khóa thực thể: một phiếu chia nhiều PDV là nhiều thực thể (mỗi PDV một phần tiền). */
export const reconEntityKey = (caseId: string, voucherId: string) =>
  `${caseId}:${voucherId}`;

export function textsToFields(texts: ReconciliationGarageTexts): ReconFields {
  const out: ReconFields = {};
  for (const [key, value] of Object.entries(texts)) {
    if (key === 'amount' && typeof value === 'number') {
      out[key] = value.toFixed(2);
      continue;
    }
    const text = String(value ?? '').trim();
    out[key] = text || null;
  }
  return out;
}

export interface ReconciliationGarageCurrent {
  /** `reconEntityKey` → ô điền hiện tại của phiếu còn hiệu lực. */
  vouchers: Map<string, ReconciliationGarageTexts>;
  /** PDV → khóa thực thể hiện tại. */
  groups: Map<string, string[]>;
}

/** Dấu của các phiếu hiện tại của một PDV (khóa + ô điền), để phát hiện thay đổi giữa xem trước và áp dụng. */
export function groupSignature(
  current: ReconciliationGarageCurrent,
  caseId: string,
): string {
  return (current.groups.get(caseId) ?? [])
    .slice()
    .sort()
    .map((key) => `${key}=${JSON.stringify(current.vouchers.get(key) ?? null)}`)
    .join(';');
}

/** So ảnh chụp, file và hệ thống; gắn mã PDV, mã phiếu và phiếu nháp cho từng thay đổi. */
export function buildReconciliationGarageChanges(input: {
  snapshot: ReconciliationGarageExportSnapshot;
  rows: ReconciliationGarageUploadedRow[];
  current: ReconciliationGarageCurrent;
}): ReconciliationGarageChange[] {
  const { snapshot, rows, current } = input;
  const entities = snapshot.rows
    .filter((r) => r.voucherId && r.texts)
    .map((r) => ({
      entityId: reconEntityKey(r.caseId, r.voucherId!),
      groupId: r.caseId,
      fields: textsToFields(r.texts!),
      voucherCode: r.voucherCode,
    }));
  const codeOf = new Map(entities.map((e) => [e.entityId, e.voucherCode]));
  const draftOf = new Map(rows.map((r) => [r.rowNumber, r.draft]));
  const changes = diffEntityRows({
    snapshot: entities,
    uploaded: rows
      .filter((r) => r.voucherId)
      .map((r) => ({
        rowNumber: r.rowNumber,
        entityId: reconEntityKey(r.caseId, r.voucherId!),
        groupId: r.caseId,
        fields: textsToFields(r.texts),
      })),
    creates: rows
      .filter((r) => r.draft)
      .map((r) => ({
        rowNumber: r.rowNumber,
        groupId: r.caseId,
        fields: textsToFields(r.texts),
      })),
    current: {
      entities: new Map(
        [...current.vouchers].map(([k, t]) => [k, textsToFields(t)]),
      ),
      groups: current.groups,
    },
  });
  return changes.map((c) => ({
    ...c,
    caseCode: snapshot.cases[c.groupId]?.code ?? '',
    voucherCode: c.entityId ? (codeOf.get(c.entityId) ?? null) : null,
    draft:
      c.kind === 'CREATE' ? (draftOf.get(c.rowNumber ?? -1) ?? null) : null,
    managementId: null,
    groupSignature: groupSignature(current, c.groupId),
  }));
}

export const joinWarnings = (
  first: ReconciliationGarageWarning,
  second: ReconciliationGarageWarning | null,
): ReconciliationGarageWarning =>
  second
    ? {
        message: `${first.message}. ${second.message}`,
        hint: `${first.hint}; ${second.hint}`,
      }
    : first;

/** Trạng thái hiện tại của PDV để chặn tạo phiếu. */
export interface ReconciliationGarageCaseState {
  status: string;
  isDeleted: boolean;
  branchId: string | null;
}

export interface ReconciliationGarageCheckContext {
  cases: Record<string, ReconciliationGarageCaseInfo>;
  caseStates: Map<string, ReconciliationGarageCaseState>;
  /** Mã dòng tiền (hoa thường như DB) → dòng tiền V2 (không khóa). */
  managements: Map<string, ManagementRowForGarage>;
  /** Lỗi kiểm cần DB (vd. hoa hồng 6.x) theo số dòng. */
  extraErrors?: Map<number, string>;
  /** Tiền các liên kết bị gỡ trong cùng lần nhả ra, theo mã dòng tiền (số âm). */
  freedByCode?: Map<string, number>;
}

const AMOUNT_EPSILON = 0.5;

function ruleError(
  draft: ReconciliationGarageDraft,
  caseId: string,
): string | null {
  try {
    assertGarageVoucherRules({
      voucherType: draft.voucherType,
      paymentStatus: draft.status,
      amount: draft.amount,
      paymentMethod: draft.paymentMethod,
      paymentContent: draft.paymentContent,
      caseId,
      note: draft.note,
    });
    return null;
  } catch (error) {
    if (error instanceof HttpException) return error.message;
    throw error;
  }
}

/** Kiểm gắn phiếu (mới hoặc có sẵn) vào dòng tiền: đúng loại, đúng chi nhánh của PDV, không vượt tiền. */
export function managementError(
  draft: Pick<
    ReconciliationGarageDraft,
    'voucherType' | 'amount' | 'managementCode'
  >,
  row: ManagementRowForGarage | undefined,
  caseBranch: string | null,
  usedInFile: number,
): string | null {
  if (!row) return `Mã sao kê "${draft.managementCode}" không tồn tại`;
  if (row.voucher_type !== draft.voucherType) {
    return draft.voucherType === 'RECEIPT'
      ? 'Phiếu thu chỉ gắn được dòng tiền thu'
      : 'Phiếu chi chỉ gắn được dòng tiền chi';
  }
  const scoped = [row.branch_id, ...row.branch_ids].filter(Boolean);
  if (caseBranch && scoped.length && !scoped.includes(caseBranch)) {
    return `Dòng tiền ${row.voucher_code} thuộc chi nhánh khác`;
  }
  const total = Number(row.used_by_others) + usedInFile + draft.amount;
  if (total > Number(row.amount) + AMOUNT_EPSILON) {
    return `Tổng các phiếu gắn vào ${row.voucher_code} vượt số tiền dòng tiền (${total} > ${row.amount})`;
  }
  return null;
}

/**
 * Kiểm từng dòng tạo phiếu: PDV còn hiệu lực, luật nhập phiếu, mã dòng tiền (dòng tiền phải dùng được cho chi nhánh của PDV).
 * Dòng lỗi bị bỏ khỏi danh sách thay đổi và trả về như lỗi dòng.
 */
export function checkReconciliationGarageCreates(
  changes: ReconciliationGarageChange[],
  ctx: ReconciliationGarageCheckContext,
): {
  changes: ReconciliationGarageChange[];
  errors: ReconciliationGarageRowError[];
  /** Mã dòng tiền → tổng tiền các phiếu mới trong file sẽ gắn vào (để kiểm tiếp các LINK_ADD). */
  usedByCode: Map<string, number>;
} {
  const errors: ReconciliationGarageRowError[] = [];
  const kept: ReconciliationGarageChange[] = [];
  const usedByCode = new Map<string, number>(ctx.freedByCode);
  for (const change of changes) {
    if (change.kind !== 'CREATE' || !change.draft) {
      kept.push(change);
      continue;
    }
    const draft = change.draft;
    const rowNumber = change.rowNumber ?? 0;
    const state = ctx.caseStates.get(change.groupId);
    const caseCode = ctx.cases[change.groupId]?.code ?? '';
    let message: string | null = null;
    let hint: string = RECONCILIATION_GARAGE_HINTS.caseCancelled;
    if (!state || state.isDeleted) message = `PDV ${caseCode} không còn`;
    else if (state.status === 'CANCELLED') {
      message = `PDV ${caseCode} đã hủy, không ghi thu chi`;
    } else {
      hint = RECONCILIATION_GARAGE_HINTS.rule;
      message = ruleError(draft, change.groupId);
      message ??= ctx.extraErrors?.get(rowNumber) ?? null;
    }
    if (message) {
      errors.push({ rowNumber, message, hint, sheet: 'RECON' });
      continue;
    }
    let managementId: string | null = null;
    let warning: ReconciliationGarageWarning | null = null;
    if (draft.managementCode) {
      const row = ctx.managements.get(draft.managementCode);
      const used = usedByCode.get(draft.managementCode) ?? 0;
      const linkError = managementError(
        draft,
        row,
        state?.branchId ?? null,
        used,
      );
      if (linkError) {
        // Mã dòng tiền không dùng được: vẫn tạo phiếu nếu kế toán chọn, chỉ bỏ phần gắn sao kê.
        warning = {
          message: reconciliationGarageUnlinkedWarning(linkError),
          hint: RECONCILIATION_GARAGE_HINTS.management,
        };
      } else if (row) {
        managementId = row.id;
        usedByCode.set(draft.managementCode, used + draft.amount);
      }
    }
    // PDV đổi thu chi sau khi tải file: kế toán tự quyết, gộp với cảnh báo Mã dòng tiền nếu có.
    if (change.conflict) {
      warning = joinWarnings(
        {
          message: RECONCILIATION_GARAGE_CONFLICT_WARNING,
          hint: RECONCILIATION_GARAGE_HINTS.conflict,
        },
        warning,
      );
    }
    kept.push(
      warning
        ? { ...change, managementId, warning, conflict: true }
        : { ...change, managementId },
    );
  }
  return { changes: kept, errors, usedByCode };
}

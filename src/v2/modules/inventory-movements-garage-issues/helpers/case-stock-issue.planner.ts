/**
 * Planner thuần: từ trạng thái phiếu dịch vụ và phiếu xuất kho hiện có, tính việc cần làm với phiếu xuất.
 * Không đọc DB, không biết tồn kho. Service `GarageCaseStockIssueService` thực thi kết quả.
 */

/** Loại hàng không qua kho: dịch vụ (công) và chiết khấu. */
const NON_STOCK_TYPES = new Set(['DV', 'CK']);
/** Trạng thái phiếu dịch vụ đã lấy hàng khỏi kho. */
const ISSUING_STATUSES = new Set(['IN_PROGRESS', 'COMPLETED']);
const QTY_SCALE = 1000;

/** `RETRY`: phiếu xuất nháp đã đúng dòng, chỉ thử ghi sổ lại (hàng có thể vừa về). */
export type CaseStockIssueAction =
  | 'NONE'
  | 'CREATE'
  | 'REPLACE'
  | 'RETRY'
  | 'CANCEL';

export interface CaseStockLineInput {
  productCode: string | null;
  productName?: string | null;
  description?: string | null;
  unitName?: string | null;
  quantity: string | number | null;
  productTypeCode: string | null;
  /** Dòng đã xóa (xóa mềm ở V2 hoặc đã mất ở nguồn KGara). */
  deleted?: boolean;
}

export interface PlannedIssueLine {
  itemCode: string;
  itemName: string;
  unit: string;
  qty: number;
}

/** Phiếu xuất còn hiệu lực của phiếu dịch vụ (chưa hủy, chưa xóa mềm). */
export interface ExistingCaseIssue {
  status: 'DRAFT' | 'POSTED' | string;
  lines: { itemCode: string; qty: string | number }[];
}

export interface CaseStockIssuePlanInput {
  caseStatus: string;
  caseDeleted?: boolean;
  /** Ngày tạo phiếu dịch vụ, so với ngày bật tính năng. */
  caseCreatedAt: Date;
  /** Ngày bật tính năng; null là đang tắt. */
  enabledFrom: Date | null;
  lines: CaseStockLineInput[];
  existing: ExistingCaseIssue | null;
  /** Người dùng đổi kho lấy hàng: lập lại phiếu xuất dù dòng không đổi. */
  rebuild?: boolean;
}

export interface CaseStockIssuePlan {
  action: CaseStockIssueAction;
  /** Dòng phiếu xuất mong muốn; rỗng khi `NONE` hoặc `CANCEL`. */
  lines: PlannedIssueLine[];
}

const NOTHING: CaseStockIssuePlan = { action: 'NONE', lines: [] };

const codeKey = (code: string) => code.trim().toUpperCase();
const roundQty = (qty: number) => Math.round(qty * QTY_SCALE) / QTY_SCALE;

/** Đọc `GARAGE_CASE_STOCK_ISSUE_FROM` (ISO date). Trống hoặc sai định dạng thì coi như tắt. */
export function parseCaseStockIssueFrom(
  raw: string | undefined | null,
): Date | null {
  const value = raw?.trim();
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Gộp dòng phụ tùng theo mã: bỏ dòng dịch vụ, chiết khấu, không mã, đã xóa và số lượng không dương. */
export function aggregateCaseStockLines(
  lines: CaseStockLineInput[],
): PlannedIssueLine[] {
  const byCode = new Map<string, PlannedIssueLine>();
  for (const line of lines) {
    if (line.deleted) continue;
    const code = line.productCode?.trim();
    if (!code) continue;
    if (NON_STOCK_TYPES.has((line.productTypeCode ?? '').trim().toUpperCase()))
      continue;
    const qty = Number(line.quantity ?? 0);
    if (!Number.isFinite(qty) || qty <= 0) continue;

    const found = byCode.get(codeKey(code));
    if (found) {
      found.qty = roundQty(found.qty + qty);
      continue;
    }
    byCode.set(codeKey(code), {
      itemCode: code,
      itemName: line.productName?.trim() || line.description?.trim() || code,
      unit: line.unitName?.trim() || 'Cái',
      qty: roundQty(qty),
    });
  }
  return [...byCode.values()].filter((line) => line.qty > 0);
}

/** Hai bộ dòng giống nhau khi cùng tập mã và cùng số lượng từng mã. */
function sameLines(
  wanted: PlannedIssueLine[],
  existing: ExistingCaseIssue['lines'],
): boolean {
  const current = new Map<string, number>();
  for (const line of existing) {
    const key = codeKey(line.itemCode);
    current.set(key, roundQty((current.get(key) ?? 0) + Number(line.qty)));
  }
  if (current.size !== wanted.length) return false;
  return wanted.every(
    (line) => current.get(codeKey(line.itemCode)) === line.qty,
  );
}

export function planCaseStockIssue(
  input: CaseStockIssuePlanInput,
): CaseStockIssuePlan {
  const { enabledFrom, existing } = input;
  // Tắt, hoặc phiếu tạo trước ngày bật: không đụng tới kho, kể cả phiếu xuất đã có.
  if (!enabledFrom || input.caseCreatedAt < enabledFrom) return NOTHING;

  const issuing = !input.caseDeleted && ISSUING_STATUSES.has(input.caseStatus);
  if (!issuing) return existing ? { action: 'CANCEL', lines: [] } : NOTHING;
  // Phiếu đã Hoàn thành giữ nguyên phiếu xuất đã ghi sổ, kể cả khi dòng phụ tùng bị sửa hay xóa hết.
  // Phiếu xuất còn nháp chưa đụng tới kho nên vẫn khớp dòng và thử ghi sổ như lúc Đang sửa.
  if (input.caseStatus === 'COMPLETED' && existing?.status === 'POSTED') {
    return NOTHING;
  }

  const wanted = aggregateCaseStockLines(input.lines);
  if (wanted.length === 0) {
    return existing ? { action: 'CANCEL', lines: [] } : NOTHING;
  }
  if (!existing) return { action: 'CREATE', lines: wanted };
  if (input.rebuild || !sameLines(wanted, existing.lines)) {
    return { action: 'REPLACE', lines: wanted };
  }
  return existing.status === 'DRAFT'
    ? { action: 'RETRY', lines: wanted }
    : NOTHING;
}

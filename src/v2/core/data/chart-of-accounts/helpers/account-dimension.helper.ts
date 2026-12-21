import {
  INVOICE_FLAGS,
  type InvoiceFlag,
} from '../contracts/chart-of-accounts-core.contract';

/** Độ dài cột `account_code`. */
export const ACCOUNT_CODE_MAX_LENGTH = 50;

const BRANCH_NO = /^\d{2}$/;

/** Tài khoản tối thiểu để duyệt cây và lập kế hoạch sinh tài khoản con. */
export interface DimensionAccountNode {
  id: string;
  accountCode: string;
  accountName: string;
  accountType: string;
  parentId: string | null;
  /** Khác null khi chính nó là tài khoản con theo chi nhánh và hóa đơn. */
  baseAccountId: string | null;
  branchId?: string | null;
  invoiceFlag?: number | null;
}

export interface DimensionBranch {
  id: string;
  code: string;
  branchNo: string;
}

export interface PlannedChildAccount {
  accountCode: string;
  accountName: string;
  accountType: string;
  /** Tài khoản lá gốc: vừa là cha trong cây, vừa là `baseAccountId`. */
  baseAccountId: string;
  branchId: string;
  invoiceFlag: InvoiceFlag;
}

export interface ChildAccountPlan {
  toCreate: PlannedChildAccount[];
  /** Số tổ hợp (gốc, chi nhánh, Y) đã có tài khoản con. */
  skippedExisting: number;
  /** Mã định sinh nhưng đã thuộc về một tài khoản khác. */
  conflicts: string[];
}

/** Khóa tra tài khoản con theo chiều. */
export const dimensionKey = (
  baseAccountId: string,
  branchId: string,
  invoiceFlag: number,
): string => `${baseAccountId}|${branchId}|${invoiceFlag}`;

/** Ghép mã tài khoản con `<mã gốc><XX><Y>`. */
export function buildChildCode(
  baseCode: string,
  branchNo: string,
  invoiceFlag: InvoiceFlag,
): string {
  const base = baseCode.trim();
  if (!base) throw new RangeError('Mã tài khoản gốc trống');
  if (!BRANCH_NO.test(branchNo)) {
    throw new RangeError(`Mã số chi nhánh "${branchNo}" phải gồm 2 chữ số`);
  }
  if (!INVOICE_FLAGS.includes(invoiceFlag)) {
    throw new RangeError('Cờ hóa đơn chỉ nhận 0 hoặc 1');
  }
  const code = `${base}${branchNo}${invoiceFlag}`;
  if (code.length > ACCOUNT_CODE_MAX_LENGTH) {
    throw new RangeError(
      `Mã tài khoản con "${code}" dài quá ${ACCOUNT_CODE_MAX_LENGTH} ký tự`,
    );
  }
  return code;
}

/** Tên tài khoản con: tên gốc kèm mã chi nhánh và trạng thái hóa đơn. */
export function buildChildName(
  baseName: string,
  branchCode: string,
  invoiceFlag: InvoiceFlag,
): string {
  const suffix = ` - ${branchCode} - ${invoiceFlag === 1 ? 'Có HĐ' : 'Không HĐ'}`;
  return `${baseName.slice(0, 255 - suffix.length)}${suffix}`;
}

/**
 * Các tài khoản lá gốc dưới `rootId` (tính cả chính nó): tài khoản thường
 * không còn tài khoản thường nào bên dưới. Tài khoản con theo chiều bị bỏ qua.
 */
export function findSplitLeaves<T extends DimensionAccountNode>(
  rootId: string,
  accounts: readonly T[],
): T[] {
  const plain = accounts.filter((a) => !a.baseAccountId);
  const childrenOf = new Map<string, T[]>();
  for (const a of plain) {
    if (!a.parentId) continue;
    const list = childrenOf.get(a.parentId) ?? [];
    list.push(a);
    childrenOf.set(a.parentId, list);
  }
  const root = plain.find((a) => a.id === rootId);
  if (!root) return [];

  const leaves: T[] = [];
  const seen = new Set<string>();
  const stack: T[] = [root];
  while (stack.length) {
    const node = stack.pop() as T;
    if (seen.has(node.id)) continue;
    seen.add(node.id);
    const children = childrenOf.get(node.id) ?? [];
    if (children.length) stack.push(...children);
    else leaves.push(node);
  }
  return leaves.sort((a, b) => a.accountCode.localeCompare(b.accountCode));
}

/**
 * Liệt kê tài khoản con cần sinh cho lá × chi nhánh × Y.
 * `accounts` là toàn bộ danh mục chưa xóa; `takenCodes` gồm cả mã đã xóa mềm
 * (mã unique toàn phần). Chạy lại với cùng dữ liệu không sinh trùng.
 */
export function planChildren(
  leaves: readonly DimensionAccountNode[],
  branches: readonly DimensionBranch[],
  accounts: readonly DimensionAccountNode[],
  takenCodes: ReadonlySet<string>,
): ChildAccountPlan {
  const existing = new Set(
    accounts
      .filter((a) => a.baseAccountId && a.branchId && a.invoiceFlag != null)
      .map((a) =>
        dimensionKey(
          a.baseAccountId as string,
          a.branchId as string,
          a.invoiceFlag as number,
        ),
      ),
  );
  const plan: ChildAccountPlan = {
    toCreate: [],
    skippedExisting: 0,
    conflicts: [],
  };
  const planned = new Set<string>();
  for (const leaf of leaves) {
    for (const branch of branches) {
      for (const flag of INVOICE_FLAGS) {
        if (existing.has(dimensionKey(leaf.id, branch.id, flag))) {
          plan.skippedExisting += 1;
          continue;
        }
        const accountCode = buildChildCode(
          leaf.accountCode,
          branch.branchNo,
          flag,
        );
        if (takenCodes.has(accountCode) || planned.has(accountCode)) {
          plan.conflicts.push(accountCode);
          continue;
        }
        planned.add(accountCode);
        plan.toCreate.push({
          accountCode,
          accountName: buildChildName(leaf.accountName, branch.code, flag),
          accountType: leaf.accountType,
          baseAccountId: leaf.id,
          branchId: branch.id,
          invoiceFlag: flag,
        });
      }
    }
  }
  return plan;
}

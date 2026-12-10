/**
 * Plan B (KINDU-3940): sửa cấn trừ HĐ ↔ sao kê cho phiếu garage trước 07/2026.
 * Chỉ sửa dòng `erp_invoice_voucher_netoff`, không tạo phiếu thu (sổ nợ chỉ tính từ 07/2026).
 * Hàm thuần: nhận trạng thái hiện tại, trả các bước cần làm và lỗi chặn.
 */

/** HĐ bị thay thế (4) hoặc bị hủy (6) không được giữ cấn trừ. */
export const NETOFF_BLOCKED_INVOICE_STATUSES = [4, 6] as const;

export interface NetoffFixTarget {
  /** Số HĐ đầu ra (ký hiệu `serialNo`). */
  invoiceNo: string;
  serialNo: string;
  /** `reference_number` của dòng sao kê. */
  bankRef: string;
  amount: number;
  action: 'REMOVE' | 'ADD';
  reason: string;
}

export interface InvoiceFacts {
  id: string;
  total: number;
  status: number;
  /** Tổng cấn trừ hiện có của HĐ (mọi dòng sao kê). */
  netoff: number;
}

export interface BankFacts {
  id: string;
  credit: number;
  /** Tổng cấn trừ hiện có của dòng sao kê (mọi HĐ). */
  netoff: number;
  isLoan: boolean;
}

export interface NetoffFixFacts {
  invoices: Map<string, InvoiceFacts>;
  banks: Map<string, BankFacts>;
  /** Cấn trừ hiện có, khóa `${invoiceKey}|${bankRef}` → số tiền. */
  existing: Map<string, number>;
}

export type NetoffFixStep =
  | {
      kind: 'DELETE';
      target: NetoffFixTarget;
      invoiceId: string;
      bankId: string;
    }
  | {
      kind: 'INSERT';
      target: NetoffFixTarget;
      invoiceId: string;
      bankId: string;
    }
  | { kind: 'SKIP'; target: NetoffFixTarget; note: string };

export interface NetoffFixPlan {
  steps: NetoffFixStep[];
  errors: string[];
}

export const invoiceKey = (serialNo: string, invoiceNo: string): string =>
  `${serialNo}-${invoiceNo}`;

const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.5;

/** Bỏ (REMOVE) chạy trước thêm (ADD) để tổng cấn trừ của HĐ/sao kê được giải phóng trước khi kiểm vượt. */
export function planNetoffFix(
  targets: readonly NetoffFixTarget[],
  facts: NetoffFixFacts,
): NetoffFixPlan {
  const steps: NetoffFixStep[] = [];
  const errors: string[] = [];
  const invNet = new Map<string, number>();
  const bankNet = new Map<string, number>();
  // Bản sao để REMOVE rồi ADD cùng một cặp HĐ↔sao kê (đổi số tiền) không bị coi là đã có cấn trừ.
  const existing = new Map(facts.existing);
  const ordered = [
    ...targets.filter((t) => t.action === 'REMOVE'),
    ...targets.filter((t) => t.action === 'ADD'),
  ];

  for (const t of ordered) {
    const ik = invoiceKey(t.serialNo, t.invoiceNo);
    const label = `HĐ ${ik} ↔ ${t.bankRef}`;
    const inv = facts.invoices.get(ik);
    const bank = facts.banks.get(t.bankRef);
    if (!inv) {
      errors.push(`${label}: không tìm thấy HĐ`);
      continue;
    }
    if (!bank) {
      errors.push(`${label}: không tìm thấy dòng sao kê`);
      continue;
    }
    if (!invNet.has(ik)) invNet.set(ik, inv.netoff);
    if (!bankNet.has(t.bankRef)) bankNet.set(t.bankRef, bank.netoff);
    const current = existing.get(`${ik}|${t.bankRef}`);

    if (t.action === 'REMOVE') {
      if (current === undefined) {
        steps.push({ kind: 'SKIP', target: t, note: 'đã gỡ' });
        continue;
      }
      if (!same(current, t.amount)) {
        errors.push(
          `${label}: cấn trừ hiện có ${current}, kế hoạch ${t.amount}`,
        );
        continue;
      }
      invNet.set(ik, invNet.get(ik)! - current);
      bankNet.set(t.bankRef, bankNet.get(t.bankRef)! - current);
      existing.delete(`${ik}|${t.bankRef}`);
      steps.push({
        kind: 'DELETE',
        target: t,
        invoiceId: inv.id,
        bankId: bank.id,
      });
      continue;
    }

    if (current !== undefined) {
      if (same(current, t.amount)) {
        steps.push({ kind: 'SKIP', target: t, note: 'đã cấn trừ' });
      } else {
        errors.push(
          `${label}: đã có cấn trừ ${current}, khác kế hoạch ${t.amount}`,
        );
      }
      continue;
    }
    if (
      (NETOFF_BLOCKED_INVOICE_STATUSES as readonly number[]).includes(
        inv.status,
      )
    ) {
      errors.push(
        `${label}: HĐ trạng thái ${inv.status} (bị thay thế/hủy), không được cấn trừ`,
      );
      continue;
    }
    if (bank.isLoan) {
      errors.push(`${label}: sao kê vay vốn, không dùng để cấn trừ`);
      continue;
    }
    const nextInv = invNet.get(ik)! + t.amount;
    const nextBank = bankNet.get(t.bankRef)! + t.amount;
    if (nextInv > inv.total + 0.5) {
      errors.push(`${label}: cấn trừ vượt HĐ (${nextInv} > ${inv.total})`);
      continue;
    }
    if (nextBank > bank.credit + 0.5) {
      errors.push(
        `${label}: cấn trừ vượt sao kê (${nextBank} > ${bank.credit})`,
      );
      continue;
    }
    invNet.set(ik, nextInv);
    bankNet.set(t.bankRef, nextBank);
    steps.push({
      kind: 'INSERT',
      target: t,
      invoiceId: inv.id,
      bankId: bank.id,
    });
  }
  return { steps, errors };
}

/** Dòng ghi chú đợt 2 (WO/GSM). */
export const NETOFF_FIX_WO_MARKER = '[Cấn trừ đợt 2 - WO]';

const vnd = (n: number): string => Math.round(n).toLocaleString('vi-VN');

/** Nội dung ghi chú cho từng HĐ và từng sao kê theo danh sách đã duyệt (hàm thuần). */
export function buildNetoffNotes(
  targets: readonly NetoffFixTarget[],
  date = '10/12/2026',
): { invoices: Map<string, string>; banks: Map<string, string> } {
  const inv = new Map<string, string[]>();
  const bank = new Map<string, string[]>();
  const push = (m: Map<string, string[]>, k: string, v: string): void => {
    m.set(k, [...(m.get(k) ?? []), v]);
  };
  for (const t of targets) {
    const verb = t.action === 'ADD' ? 'Cấn trừ' : 'Đã gỡ cấn trừ';
    push(
      inv,
      invoiceKey(t.serialNo, t.invoiceNo),
      `${date}: ${verb} sao kê ${t.bankRef} ${vnd(t.amount)} (${t.reason}).`,
    );
    push(
      bank,
      t.bankRef,
      `${date}: ${verb} HĐ ${t.invoiceNo} ${vnd(t.amount)} (${t.reason}).`,
    );
  }
  const join = (m: Map<string, string[]>): Map<string, string> =>
    new Map([...m].map(([k, v]) => [k, v.join(' ')]));
  return { invoices: join(inv), banks: join(bank) };
}

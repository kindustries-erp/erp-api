import { toMoney } from '@/v2/core/flows/debts';
import {
  differs,
  toAmount,
} from '@/v2/modules/cases-garage/rules/case-money.rules';

/** Dòng phải trả phần vật tư xuất kho (TK 152) khi đã tách được theo bút toán. */
export const STOCK_SUPPLIER_CODE = 'VAT_TU_KHO';
/** Bút toán 331 không ghi đối tác: gộp chung một dòng NCC chưa xác định. */
export const SUPPLIER_UNKNOWN_KEY = 'NCC_CHUA_XAC_DINH';
const PARTY_KEY_MAX = 100;

export interface PayableParty {
  /** Khóa dòng nợ trong vụ việc (`party_key`): mã đối tác, thiếu mã thì `name:<tên>`. */
  partyKey: string;
  partyCode: string;
  partyName: string | null;
  amount: number;
}

export interface CasePayableSplit {
  /** Phần còn lại sau khi tách NCC gia công; nằm ở dòng `party_key ''`, giữ cả khi bằng 0. */
  stock: number;
  /** Tổng TK 331 + 152 khớp phần NCC: dòng còn lại là vật tư kho thật. */
  stockFromJournal: boolean;
  /** Một dòng cho mỗi NCC gia công (TK 331), sắp theo `partyKey`. */
  suppliers: PayableParty[];
  /** Người nhận hoa hồng (TK 335) khi cả phiếu chỉ có đúng một người. */
  commissionRecipient: Omit<PayableParty, 'amount' | 'partyKey'> | null;
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

interface CreditLine {
  account: string;
  code: string;
  name: string;
  amount: number;
}

function creditLines(items: unknown): CreditLine[] {
  if (!Array.isArray(items)) return [];
  return (items as Record<string, unknown>[]).flatMap((item) => {
    const amount = Math.max(0, toAmount(item?.ChiPhi ?? item?.GiaTriTien) ?? 0);
    if (amount <= 0) return [];
    return [
      {
        account: text(item?.TaiKhoanCoCode),
        code: text(item?.DoiTacCoCode),
        name: text(item?.DoiTacCoName),
        amount,
      },
    ];
  });
}

const partyKeyOf = (l: CreditLine): string =>
  (l.code || (l.name ? `name:${l.name}` : SUPPLIER_UNKNOWN_KEY)).slice(
    0,
    PARTY_KEY_MAX,
  );

/**
 * Tách phần phải trả NCC của một vụ việc theo bút toán lãi gộp (hàm thuần):
 * - Mỗi đối tác có của TK 331 thành một dòng, số tiền = tổng `ChiPhi` của đối tác đó.
 * - Phần còn lại ở dòng vật tư kho. Tổng các dòng luôn bằng `supplierAmount`.
 * - Tổng 331 vượt `supplierAmount` (sổ lệch, chi phí sửa đè) thì không tách: cả số ở dòng gốc.
 * Hoa hồng không tách dòng; chỉ trả người nhận TK 335 khi phiếu có đúng một người.
 */
export function splitCasePayable(
  journalItems: unknown,
  supplierAmount: number,
): CasePayableSplit {
  const total = toMoney(Math.max(0, supplierAmount));
  const lines = creditLines(journalItems);
  const byParty = new Map<string, PayableParty>();
  let sum331 = 0;
  let sum152 = 0;
  for (const l of lines) {
    if (l.account === '152') sum152 += l.amount;
    if (l.account !== '331') continue;
    sum331 += l.amount;
    const key = partyKeyOf(l);
    const hit = byParty.get(key);
    if (hit) hit.amount += l.amount;
    else
      byParty.set(key, {
        partyKey: key,
        partyCode: l.code || SUPPLIER_UNKNOWN_KEY,
        partyName: l.name || null,
        amount: l.amount,
      });
  }

  const recipients = new Map<string, CreditLine>();
  for (const l of lines) {
    if (l.account === '335' && (l.code || l.name))
      recipients.set(l.code || `name:${l.name}`, l);
  }
  const only = recipients.size === 1 ? [...recipients.values()][0] : null;
  const commissionRecipient = only
    ? { partyCode: only.code || only.name, partyName: only.name || null }
    : null;

  if (sum331 <= 0 || sum331 - total > 1) {
    return {
      stock: total,
      // Không có 331: cả phần NCC là vật tư kho khi TK 152 khớp.
      stockFromJournal: sum331 <= 0 && total > 0 && !differs(sum152, total),
      suppliers: [],
      commissionRecipient,
    };
  }
  const suppliers = [...byParty.values()]
    .map((p) => ({ ...p, amount: toMoney(p.amount) }))
    .sort((a, b) =>
      a.partyKey < b.partyKey ? -1 : a.partyKey > b.partyKey ? 1 : 0,
    );
  const assigned = suppliers.reduce((s, p) => s + p.amount, 0);
  return {
    stock: toMoney(Math.max(0, total - assigned)),
    stockFromJournal: !differs(sum331 + sum152, total),
    suppliers,
    commissionRecipient,
  };
}

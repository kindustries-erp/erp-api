import type { EntityManager } from 'typeorm';
import type { DebtDirection } from './debt-account.contract';

/** Nợ phát sinh từ một chứng từ nguồn (vụ việc, phiếu nhập kho...). Khóa: nguồn + chiều + đối tượng nợ + `partyKey`. */
export interface UpsertDebtOriginCommand {
  /** Đơn vị KGara; `null` với chứng từ nhập ở ERP (phiếu dịch vụ V2). */
  branchExternalId: string | null;
  /** Chi nhánh ERP; `undefined` thì giữ nguyên giá trị đang có của dòng nợ. */
  branchId?: string | null;
  sourceType: string;
  sourceId: string;
  direction: DebtDirection;
  partyType: string;
  /** Tách nhiều khoản cùng loại đối tượng (ví dụ từng NCC); bỏ trống là khoản mặc định `''`. */
  partyKey?: string;
  partyCode: string;
  partyName?: string | null;
  caseId?: string | null;
  partnerId?: string | null;
  licensePlate?: string | null;
  /** Số nợ gốc mới (>= 0). */
  originalAmount: number;
  dueBaseDate?: string | null;
  excluded?: boolean;
  /** SYNC (suy ra từ nguồn), MANUAL hoặc LEGACY. */
  origin?: string;
}

export interface VoidDebtOriginCommand {
  sourceType: string;
  sourceId: string;
  direction: DebtDirection;
  partyType: string;
  /** Bỏ trống là khoản mặc định `''`. */
  partyKey?: string;
}

/**
 * Cổng phát sinh nợ: mọi luồng tạo hoặc đổi nợ gốc gọi cổng này trong transaction của chính nó.
 * KHÔNG đổi `settled_amount` (đó là việc của `DebtSettlementPort`); chỉ tính lại `balance_amount` từ số đã phân bổ.
 */
export interface DebtOriginPort {
  upsertOrigin(
    manager: EntityManager,
    command: UpsertDebtOriginCommand,
  ): Promise<{ debtId: string; created: boolean }>;

  /** Đánh dấu VOID khi nguồn bị hủy; trả false nếu không có dòng nợ. */
  voidOrigin(
    manager: EntityManager,
    command: VoidDebtOriginCommand,
  ): Promise<boolean>;
}

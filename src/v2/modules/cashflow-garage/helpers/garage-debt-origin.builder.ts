import { toMoney, type UpsertDebtOriginCommand } from '@/v2/core/flows/debts';
import { resolveStoredNetPayable } from '../rules/stored-net-payable.rules';
import type { KgaraCase } from '@/kgara-api-core/entities/kgara_case.entity';
import type { LedgerCommissionSplit } from '@/v2/modules/cases-garage/rules/case-commission.rules';
import { insuranceReceivable } from '@/v2/modules/cases-garage/helpers/case-list.mapper';
import { GARAGE_DEBT_BASELINE_DATE } from './garage-debt-sql.helper';
import { splitCasePayable, STOCK_SUPPLIER_CODE } from './payable-split.rule';

/** Hãng bảo hiểm / NCC chưa xác định; người dùng gán sau qua `PATCH ledger/:debtId/party`. */
export const INSURER_UNKNOWN_CODE = 'BH_CHUA_XAC_DINH';
export const SUPPLIER_UNKNOWN_CODE = 'NCC_CHUA_XAC_DINH';
export const BROKER_UNKNOWN_CODE = 'MG_CHUA_XAC_DINH';
export const ASSESSOR_UNKNOWN_CODE = 'GDV_CHUA_XAC_DINH';

/** Dòng nợ hoa hồng theo đơn. HH chung không có dòng nợ phải trả: nó là phần KGara trừ cho khách. */
const COMMISSION_LINES = [
  {
    kind: 'broker',
    partyType: 'COMMISSION_BROKER',
    partyCode: BROKER_UNKNOWN_CODE,
  },
  {
    kind: 'assessor',
    partyType: 'COMMISSION_ASSESSOR',
    partyCode: ASSESSOR_UNKNOWN_CODE,
  },
] as const;

export type CaseDebtKey = Pick<
  UpsertDebtOriginCommand,
  'direction' | 'partyType' | 'partyKey'
>;

/** Khóa đầy đủ của dòng nợ trong một vụ việc; `partyKey` thiếu là ''. */
export const caseDebtKeyOf = (k: CaseDebtKey): string =>
  `${k.direction}|${k.partyType}|${k.partyKey ?? ''}`;

type CaseDebtSource = Pick<
  KgaraCase,
  | 'id'
  | 'branchExternalId'
  | 'bienSoXe'
  | 'khachHangCode'
  | 'khachHangName'
  | 'tinhTrangDichVu'
  | 'tenTinhTrangDichVu'
  | 'tienCoThue'
  | 'ngayHoanThanhCongViec'
  | 'ngayPhatSinh'
  | 'excludeFromReports'
  | 'excludeFromDebt'
  | 'kgaraDeletedAt'
  | 'rawData'
> & {
  /** Tổng và phần bảo hiểm trả đã sửa trên V2; có thì thay số KGara khi dựng nợ phải thu. */
  v2Receivable?: { total: number; insurer: number } | null;
};

const dateOnly = (d: Date | string | null | undefined): string | null =>
  d ? new Date(d).toISOString().slice(0, 10) : null;

/** Cùng điều kiện với `COMPLETED_CASE_CONDITIONS` ở lớp đọc (tính bằng TS thay vì SQL). */
function isCompleted(c: CaseDebtSource): boolean {
  if (c.kgaraDeletedAt || c.excludeFromReports || c.excludeFromDebt) {
    return false;
  }
  const name = (c.tenTinhTrangDichVu ?? '').toLowerCase();
  const done =
    c.tinhTrangDichVu === 3 ||
    name === 'kết thúc' ||
    name.includes('kết thúc') ||
    name.includes('hoàn tất');
  return done && !!c.ngayHoanThanhCongViec;
}

/**
 * Nợ gốc của một vụ việc, đúng công thức lớp đọc hiện tại:
 * - Phải thu = số ròng sau chiết khấu; vụ bảo hiểm tách thành INSURER (chặn trên bằng tổng) + CUSTOMER (phần còn lại).
 *   HH chung là tiền KGara trừ cho khách: dòng CUSTOMER trừ thêm HH chung (không âm), không tạo phiếu thu bù.
 * - Phải trả = chi phí V2 của phiếu đã Kết thúc (3), người gọi tính bằng `resolveLegacyCasePayable`
 *   (chiết khấu TK521 không phải chi phí). `commissions` là phần đứng tên người nhận hoa hồng; dòng NCC
 *   bằng phần còn lại và vẫn giữ khi bằng 0 để khoản đã chi thường còn chỗ phân bổ.
 * - Phần NCC tách theo bút toán (`splitCasePayable`): mỗi NCC gia công TK 331 một dòng (`partyKey` = mã),
 *   phần còn lại ở dòng gốc `partyKey ''` (vật tư kho). Hoa hồng không tách; có đúng một dòng hoa hồng và
 *   một người nhận TK 335 thì ghi tên người nhận.
 * Vụ việc không đủ điều kiện trả mảng rỗng; người gọi void các dòng đang có mà không còn trong kết quả.
 */
export function buildCaseDebtOrigins(
  c: CaseDebtSource,
  payableCost: number | string | null,
  commissions: LedgerCommissionSplit | null = null,
  journalItems: unknown = null,
  generalCommission: number | string | null = null,
): UpsertDebtOriginCommand[] {
  if (!isCompleted(c) || !c.branchExternalId) return [];
  const dueBaseDate = dateOnly(c.ngayHoanThanhCongViec);
  if (!dueBaseDate || dueBaseDate < GARAGE_DEBT_BASELINE_DATE) return [];

  const common = {
    branchExternalId: c.branchExternalId,
    sourceType: 'CASE',
    sourceId: c.id,
    caseId: c.id,
    licensePlate: c.bienSoXe?.trim() || null,
    dueBaseDate,
    origin: 'SYNC',
  };
  const out: UpsertDebtOriginCommand[] = [];

  const net = toMoney(c.v2Receivable?.total ?? resolveStoredNetPayable(c));
  const insurance = Math.min(
    net,
    toMoney(c.v2Receivable?.insurer ?? insuranceReceivable(c.rawData)),
  );
  if (insurance > 0) {
    out.push({
      ...common,
      direction: 'RECEIVABLE',
      partyType: 'INSURER',
      partyCode: INSURER_UNKNOWN_CODE,
      partyName: null,
      originalAmount: insurance,
    });
  }
  out.push({
    ...common,
    direction: 'RECEIVABLE',
    partyType: 'CUSTOMER',
    partyCode: c.khachHangCode ?? '',
    partyName: c.khachHangName ?? null,
    originalAmount: Math.max(
      0,
      toMoney(net - insurance - toMoney(generalCommission ?? 0)),
    ),
  });

  const cost = toMoney(payableCost ?? 0);
  if (c.tinhTrangDichVu === 3 && cost > 0) {
    const supplierAmount = Math.max(
      0,
      cost - (commissions?.broker ?? 0) - (commissions?.assessor ?? 0),
    );
    const split = splitCasePayable(journalItems, supplierAmount);
    out.push({
      ...common,
      direction: 'PAYABLE',
      partyType: 'SUPPLIER',
      partyKey: '',
      partyCode: split.stockFromJournal
        ? STOCK_SUPPLIER_CODE
        : SUPPLIER_UNKNOWN_CODE,
      partyName: null,
      originalAmount: split.stock,
    });
    for (const s of split.suppliers) {
      out.push({
        ...common,
        direction: 'PAYABLE',
        partyType: 'SUPPLIER',
        partyKey: s.partyKey,
        partyCode: s.partyCode,
        partyName: s.partyName,
        originalAmount: s.amount,
      });
    }
    const lines = COMMISSION_LINES.filter(
      (l) => toMoney(commissions?.[l.kind] ?? 0) > 0,
    );
    const recipient = lines.length === 1 ? split.commissionRecipient : null;
    for (const line of lines) {
      out.push({
        ...common,
        direction: 'PAYABLE',
        partyType: line.partyType,
        partyKey: '',
        partyCode: recipient?.partyCode ?? line.partyCode,
        partyName: recipient?.partyName ?? null,
        originalAmount: toMoney(commissions?.[line.kind] ?? 0),
      });
    }
  }
  return out;
}

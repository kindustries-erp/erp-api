import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';

/** `tinh_trang_dich_vu` của KGara → trạng thái v2. */
const KGARA_TO_STATUS: Readonly<Record<number, CaseStatus>> = {
  0: CaseStatus.INTAKE,
  1: CaseStatus.QUOTED,
  2: CaseStatus.IN_PROGRESS,
  3: CaseStatus.COMPLETED,
  9: CaseStatus.CANCELLED,
};

const STATUS_TO_KGARA: Readonly<Record<CaseStatus, number>> = {
  [CaseStatus.INTAKE]: 0,
  [CaseStatus.QUOTED]: 1,
  [CaseStatus.IN_PROGRESS]: 2,
  [CaseStatus.COMPLETED]: 3,
  [CaseStatus.CANCELLED]: 9,
};

/** Mã lạ hoặc null: rơi về `INTAKE`, `kgaraStatusCode` gốc vẫn được giữ riêng. */
export function kgaraCodeToStatus(code: number | null | undefined): CaseStatus {
  return (code != null && KGARA_TO_STATUS[code]) || CaseStatus.INTAKE;
}

export function statusToKgaraCode(status: CaseStatus): number {
  return STATUS_TO_KGARA[status];
}

/** Chuyển trạng thái hợp lệ cho xe NATIVE. */
const TRANSITIONS: Readonly<Record<CaseStatus, readonly CaseStatus[]>> = {
  [CaseStatus.INTAKE]: [
    CaseStatus.QUOTED,
    CaseStatus.IN_PROGRESS,
    CaseStatus.CANCELLED,
  ],
  [CaseStatus.QUOTED]: [CaseStatus.IN_PROGRESS, CaseStatus.CANCELLED],
  [CaseStatus.IN_PROGRESS]: [CaseStatus.COMPLETED, CaseStatus.CANCELLED],
  [CaseStatus.COMPLETED]: [CaseStatus.IN_PROGRESS],
  [CaseStatus.CANCELLED]: [CaseStatus.INTAKE],
};

/**
 * Bảng chuyển trạng thái đồng nhất cho mọi phiếu (cả `NATIVE` và `KGARA_SYNC`): chặn bước lùi,
 * chỉ cho phép mở lại `COMPLETED → IN_PROGRESS` và `CANCELLED → INTAKE`.
 */
export function canTransition(
  from: CaseStatus,
  to: CaseStatus,
  _origin: CaseOrigin = CaseOrigin.NATIVE,
): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

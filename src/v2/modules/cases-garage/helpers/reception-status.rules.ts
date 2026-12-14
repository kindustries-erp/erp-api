import { ConflictException } from '@nestjs/common';

import {
  ReceptionStage,
  ReceptionStatus,
} from '../entities/vehicle-reception.enums';

const TRANSITIONS: Record<ReceptionStatus, ReceptionStatus[]> = {
  [ReceptionStatus.DRAFT]: [
    ReceptionStatus.RECEIVED,
    ReceptionStatus.CANCELLED,
  ],
  [ReceptionStatus.RECEIVED]: [
    ReceptionStatus.DELIVERED,
    ReceptionStatus.CANCELLED,
  ],
  [ReceptionStatus.DELIVERED]: [],
  [ReceptionStatus.CANCELLED]: [],
};

const STATUS_LABEL: Record<ReceptionStatus, string> = {
  [ReceptionStatus.DRAFT]: 'nháp',
  [ReceptionStatus.RECEIVED]: 'đã nhận xe',
  [ReceptionStatus.DELIVERED]: 'đã giao xe',
  [ReceptionStatus.CANCELLED]: 'đã hủy',
};

export function assertTransition(
  from: ReceptionStatus,
  to: ReceptionStatus,
): void {
  if (!TRANSITIONS[from]?.includes(to)) {
    throw new ConflictException(
      `Phiếu đang ${STATUS_LABEL[from] ?? from}, không chuyển sang ${STATUS_LABEL[to] ?? to} được`,
    );
  }
}

/**
 * Lần kiểm nào đang sửa được (checklist và ảnh): lần nhận khi phiếu DRAFT, lần giao khi RECEIVED.
 * Sau khi chuyển trạng thái, dữ liệu lần đó được khóa làm bằng chứng.
 */
export function canEditStage(
  status: ReceptionStatus,
  stage: ReceptionStage,
): boolean {
  return stage === ReceptionStage.RECEPTION
    ? status === ReceptionStatus.DRAFT
    : status === ReceptionStatus.RECEIVED;
}

export function assertCanEditStage(
  status: ReceptionStatus,
  stage: ReceptionStage,
): void {
  if (!canEditStage(status, stage)) {
    const when = stage === ReceptionStage.RECEPTION ? 'lúc nhận' : 'lúc giao';
    throw new ConflictException(
      `Phiếu đang ${STATUS_LABEL[status] ?? status}, không sửa được phần kiểm tra ${when}`,
    );
  }
}

/** Header sửa được khi DRAFT hoặc RECEIVED. */
export function assertCanEditHeader(status: ReceptionStatus): void {
  if (status !== ReceptionStatus.DRAFT && status !== ReceptionStatus.RECEIVED) {
    throw new ConflictException(
      `Phiếu đang ${STATUS_LABEL[status] ?? status}, không sửa được`,
    );
  }
}

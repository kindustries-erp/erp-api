import { BadRequestException } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';
import type { EntityManager } from 'typeorm';
import type { CaseGarage } from '../entities/case-garage.entity';
import { CaseOrigin, CaseStatus } from '../entities/case-garage.enums';

/** Token cổng sổ nợ của phiếu dịch vụ V2 (provider ở `cashflow-garage`, tìm lười để tránh vòng module). */
export const NATIVE_CASE_DEBT_SYNC = 'NATIVE_CASE_DEBT_SYNC';

export interface NativeCaseDebtSyncPort {
  /** Đưa dòng nợ phải thu và phân bổ phiếu thu của phiếu DV về đúng trạng thái hiện tại. */
  syncCase(
    m: EntityManager,
    caseId: string,
    actorId: string | null,
  ): Promise<void>;
  /** Phiếu DV đang có phân bổ phiếu thu còn hiệu lực vào dòng nợ của nó. */
  hasLiveAllocations(m: EntityManager, caseId: string): Promise<boolean>;
}

type CaseRef = Pick<CaseGarage, 'id' | 'origin'>;

/** Không có module sổ nợ (spec, môi trường chưa nạp) thì `null`. */
function resolvePort(moduleRef?: ModuleRef): NativeCaseDebtSyncPort | null {
  if (!moduleRef) return null;
  try {
    return moduleRef.get<NativeCaseDebtSyncPort>(NATIVE_CASE_DEBT_SYNC, {
      strict: false,
    });
  } catch {
    return null;
  }
}

/**
 * Đồng bộ sổ nợ của phiếu NATIVE trong CÙNG transaction của lệnh ghi: lỗi ném ra để rollback cả lệnh.
 * Phiếu KGara bỏ qua (đi đường `refreshCaseDebts` sau commit).
 */
export async function syncNativeCaseDebt(
  moduleRef: ModuleRef | undefined,
  m: EntityManager,
  current: CaseRef,
  actorId?: string | null,
): Promise<void> {
  if (current.origin !== CaseOrigin.NATIVE) return;
  await resolvePort(moduleRef)?.syncCase(m, current.id, actorId || null);
}

/** Phiếu NATIVE đã Hoàn thành và đã có phiếu thu trừ vào nợ thì không cho sửa báo giá/dòng. */
export async function assertNativeQuoteEditable(
  moduleRef: ModuleRef | undefined,
  m: EntityManager,
  current: CaseRef & Pick<CaseGarage, 'status'>,
): Promise<void> {
  if (current.origin !== CaseOrigin.NATIVE) return;
  if (current.status !== CaseStatus.COMPLETED) return;
  if (await resolvePort(moduleRef)?.hasLiveAllocations(m, current.id)) {
    throw new BadRequestException(
      'Phiếu dịch vụ đã Hoàn thành và đã có phiếu thu trừ nợ: hủy phân bổ phiếu thu hoặc chuyển phiếu khỏi Hoàn thành trước khi sửa báo giá.',
    );
  }
}

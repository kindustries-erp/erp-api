import { Logger } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';

/** Cổng dựng lại sổ nợ V2 của một vụ việc; `cashflow-garage` cài đặt, tìm lười để tránh vòng module. */
export const CASE_DEBTS_REFRESHER = 'GARAGE_CASE_DEBTS_REFRESHER';

export interface CaseDebtsRefresherPort {
  refreshCaseDebts(caseId: string): Promise<void>;
}

/** Chỉ gọi SAU khi commit; lỗi chỉ ghi log để không làm hỏng thao tác đã lưu. */
export async function refreshCaseDebts(
  moduleRef: ModuleRef | undefined,
  logger: Logger,
  caseId: string,
): Promise<void> {
  if (!moduleRef) return;
  try {
    const refresher = moduleRef.get<CaseDebtsRefresherPort>(
      CASE_DEBTS_REFRESHER,
      { strict: false },
    );
    await refresher.refreshCaseDebts(caseId);
  } catch (error: unknown) {
    logger.warn(
      `Không dựng lại được sổ nợ của vụ việc ${caseId}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

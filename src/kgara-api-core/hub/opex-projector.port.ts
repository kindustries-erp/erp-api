import { Logger } from '@nestjs/common';
import type { ModuleRef } from '@nestjs/core';

/** Token của cổng chiếu opex garage V1 sang V2 (provider ở `operating-expenses-garage`, V1 tìm lười để tránh vòng module). */
export const GARAGE_OPEX_PROJECTOR = 'GARAGE_OPEX_PROJECTOR';

/** Cổng V1 gọi SAU khi ghi `kgara_operating_expenses` xong. Chiếu sang `operating_expenses_garage` theo id, idempotent. */
export interface GarageOpexProjectorPort {
  /** Các dòng V1 vừa tạo hoặc sửa (id không còn ở V1 thì V2 xóa mềm). */
  projectIds(ids: string[]): Promise<unknown>;
  /** Mọi dòng V1 sinh từ một phiếu chi (tạo, sửa, xóa theo phiếu). */
  projectByVoucher(voucherId: string): Promise<unknown>;
  /** Các dòng V1 vừa bị xóa cứng. */
  removeIds(ids: string[]): Promise<unknown>;
}

/**
 * Gọi cổng chiếu opex nếu đã đăng ký; không có (spec, môi trường chưa nạp module V2) thì bỏ qua.
 * Lỗi chỉ ghi log để không làm hỏng thao tác V1; `POST /sync` và script backfill bù lệch.
 */
export async function notifyOpexProjector(
  moduleRef: ModuleRef | undefined,
  logger: Logger,
  call: (projector: GarageOpexProjectorPort) => Promise<unknown>,
): Promise<void> {
  if (!moduleRef) return;
  try {
    const projector = moduleRef.get<GarageOpexProjectorPort>(
      GARAGE_OPEX_PROJECTOR,
      { strict: false },
    );
    await call(projector);
  } catch (error: unknown) {
    logger.warn(
      `Không chiếu được opex sang v2: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

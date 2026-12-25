import type { ModuleRef } from '@nestjs/core';
import type { EntityManager } from 'typeorm';

/** Token cổng phiếu xuất kho của phiếu dịch vụ (provider ở `inventory-movements-garage-issues`, tìm lười để tránh vòng module). */
export const CASE_STOCK_ISSUE_SYNC = 'CASE_STOCK_ISSUE_SYNC';

/** Phiếu xuất kho đang liên kết với phiếu dịch vụ. */
export interface CaseStockIssueRef {
  id: string;
  voucherNo: string;
  status: string;
  /** Lý do phiếu xuất còn ở nháp: `INSUFFICIENT_STOCK`, `ITEM_NOT_IN_CATALOG`; null khi không chờ. */
  pendingReason: string | null;
  pendingItemCodes: string[];
}

export interface CaseStockIssueSyncPort {
  /** Ngày bật tính năng trừ kho theo phiếu dịch vụ; null là tắt. */
  enabledFrom(): Date | null;
  /** Đưa phiếu xuất kho của phiếu dịch vụ về đúng trạng thái và dòng phụ tùng hiện tại. */
  syncCase(
    m: EntityManager,
    caseId: string,
    actorId: string | null,
  ): Promise<unknown>;
  findByCase(
    caseId: string,
    manager?: EntityManager,
  ): Promise<CaseStockIssueRef | null>;
  /**
   * Báo cho hạch toán sau khi lệnh đã commit: phiếu xuất của phiếu dịch vụ có thể đã đổi.
   * `invoiceIds`: hóa đơn vừa gỡ khỏi phiếu, bút toán của chúng không còn tất toán số treo của phiếu.
   */
  publishChanged(
    caseId: string,
    actorId: string | null,
    invoiceIds?: string[],
  ): Promise<void>;
}

/** Không có module kho (spec, môi trường chưa nạp) thì `null`. */
function resolvePort(moduleRef?: ModuleRef): CaseStockIssueSyncPort | null {
  if (!moduleRef) return null;
  try {
    const port = moduleRef.get<CaseStockIssueSyncPort>(CASE_STOCK_ISSUE_SYNC, {
      strict: false,
    });
    return typeof port?.enabledFrom === 'function' ? port : null;
  } catch {
    return null;
  }
}

/**
 * Khớp phiếu xuất kho với phiếu dịch vụ trong CÙNG transaction của lệnh ghi: lỗi ném ra để rollback cả lệnh.
 * Thiếu tồn không phải lỗi (phiếu xuất ở lại nháp). Chưa đặt ngày bật thì không làm gì.
 */
export async function syncCaseStockIssue(
  moduleRef: ModuleRef | undefined,
  m: EntityManager,
  caseId: string,
  actorId?: string | null,
): Promise<void> {
  const port = resolvePort(moduleRef);
  if (!port?.enabledFrom()) return;
  await port.syncCase(m, caseId, actorId || null);
}

/** Phiếu xuất kho liên kết cho màn chi tiết phiếu dịch vụ; tính năng tắt hoặc chưa có thì null. */
export async function findCaseStockIssue(
  moduleRef: ModuleRef | undefined,
  caseId: string,
  manager?: EntityManager,
): Promise<CaseStockIssueRef | null> {
  const port = resolvePort(moduleRef);
  if (!port?.enabledFrom()) return null;
  return port.findByCase(caseId, manager);
}

/**
 * Gọi SAU khi lệnh phiếu dịch vụ đã commit (đổi trạng thái, sửa dòng, xóa, gắn hoặc gỡ hóa đơn):
 * bút toán giá vốn của phiếu xuất kho được dựng lại. Không bao giờ ném lỗi: dữ liệu đã lưu,
 * bút toán dựng lại được bằng đồng bộ hạch toán nhóm kho.
 */
export async function notifyCaseStockChanged(
  moduleRef: ModuleRef | undefined,
  caseId: string,
  actorId?: string | null,
  invoiceIds: string[] = [],
): Promise<void> {
  try {
    const port = resolvePort(moduleRef);
    if (!port?.enabledFrom()) return;
    if (invoiceIds.length) {
      await port.publishChanged(caseId, actorId || null, invoiceIds);
    } else {
      await port.publishChanged(caseId, actorId || null);
    }
  } catch {
    // Sau commit: bỏ qua, không làm hỏng phản hồi của lệnh đã thành công.
  }
}

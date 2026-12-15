import type { EntityManager } from 'typeorm';

/**
 * Đưa phiếu dịch vụ lên bảng tiến độ xưởng (`workshop_tracked_at`) nếu chưa có; đã có thì giữ mốc cũ.
 * Dùng khi phiếu dịch vụ được tạo hoặc gắn từ phiếu tiếp nhận: xe đã vào xưởng nên phải có trên bảng.
 */
export async function trackCaseOnWorkshopBoard(
  m: EntityManager,
  caseId: string,
  actorId?: string | null,
): Promise<void> {
  await m.query(
    `UPDATE cases_garage
        SET workshop_tracked_at = now(), workshop_tracked_by = $2
      WHERE id = $1 AND workshop_tracked_at IS NULL`,
    [caseId, actorId || null],
  );
}

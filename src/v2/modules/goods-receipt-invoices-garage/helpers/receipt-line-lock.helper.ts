import type { EntityManager } from 'typeorm';

/**
 * Khóa các dòng phiếu nhập tới hết transaction, theo thứ tự id để hai lệnh không khóa chéo nhau. Dùng chung khóa với
 * việc bù phiếu nhập. Khóa chia sẻ phiếu nhập để phiếu không bị hủy giữa chừng.
 */
export async function lockReceiptLines(
  m: EntityManager,
  lineIds: string[],
): Promise<void> {
  const ids = [...new Set(lineIds)].sort();
  for (const id of ids) {
    await m.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `garage-receipt-offset:${id}`,
    ]);
  }
  await m.query(
    `SELECT r."id" FROM "goods_receipts_garage" r
      WHERE r."id" IN (SELECT "garage_goods_receipt_id" FROM "goods_receipt_lines_garage"
                        WHERE "id" = ANY($1::uuid[]))
      ORDER BY r."id" FOR SHARE`,
    [ids],
  );
}

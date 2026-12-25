import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

/**
 * Sau lúc nhận, chi nhánh nhận có chứng từ nào còn hiệu lực lấy đi hàng cùng mã, cùng ngăn không.
 * Chứng từ đã hủy có tổng nhập xuất bằng 0 nên không tính.
 */
const USED_AFTER_RECEIPT_SQL = `
  SELECT EXISTS (
    SELECT 1
      FROM "garage_stock_transactions" r
      JOIN "garage_stock_transactions" t
        ON t."ledger_scope" = r."ledger_scope" AND t."branch_id" = r."branch_id"
       AND t."item_code" = r."item_code" AND t."invoice_flag" = r."invoice_flag"
       AND t."document_id" <> r."document_id" AND t."created_at" > r."created_at"
       AND t."transaction_type" IN ('ISSUE', 'ADJUSTMENT', 'TRANSFER_BRANCH')
     WHERE r."document_type" = $1 AND r."document_id" = $2
       AND r."transaction_type" = 'TRANSFER_BRANCH' AND r."qty_in" > 0
       AND (SELECT SUM(d."qty_in" - d."qty_out") FROM "garage_stock_transactions" d
             WHERE d."document_type" = t."document_type" AND d."document_id" = t."document_id"
               AND d."ledger_scope" = t."ledger_scope" AND d."branch_id" = t."branch_id"
               AND d."item_code" = t."item_code" AND d."invoice_flag" = t."invoice_flag") < 0
  ) AS "used"`;

/**
 * Chỉ hủy được phiếu đã nhận khi chi nhánh nhận chưa dùng hàng: rút hàng theo giá lúc nhận sau khi đã xuất
 * theo giá bình quân sẽ làm sai giá trị phần còn lại. Cùng quy tắc với hủy phiếu nhập mua.
 */
export async function assertReceivedGoodsUnused(
  manager: Pick<EntityManager, 'query'>,
  documentType: string,
  transferId: string,
): Promise<void> {
  const [row] = (await manager.query(USED_AFTER_RECEIPT_SQL, [
    documentType,
    transferId,
  ])) as { used: boolean }[];
  if (row?.used) {
    throw new ConflictException(
      'Chi nhánh nhận đã xuất, điều chỉnh hoặc chuyển tiếp hàng này nên không hủy được phiếu. Hãy lập phiếu điều chuyển ngược lại.',
    );
  }
}

import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { MIRROR_V2_TO_V1_SQL } from './legacy-bank-transaction.sql';

/**
 * Chiều V2 → V1: sau mỗi lệnh ghi dòng tiền v2 (tạo tay, sửa, import, xóa mềm lô), upsert cùng id sang
 * `erp_bank_transactions` TRONG transaction của lệnh đó, để các module V1 còn đọc bảng cũ (công nợ HĐ,
 * dashboard, kgara...) thấy dữ liệu mới. Ghi thẳng SQL nên không kích hoạt hook projector V1 → V2.
 */
@Injectable()
export class LegacyBankTransactionMirrorService {
  async mirror(manager: EntityManager, ids: string[]): Promise<void> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return;
    await manager.query(MIRROR_V2_TO_V1_SQL, [unique]);
  }
}

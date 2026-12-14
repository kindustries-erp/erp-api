import { Injectable, Logger } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';

import { TransactionAccountingService } from '@/bank-transactions-core/services/transaction-accounting.service';

/**
 * Đổi đối tượng của dòng tiền thì làm mới bút toán (phần chưa cấn trừ vào 131/331), sau khi lệnh
 * ghi đã commit. Lỗi chỉ ghi log. Lấy service qua `ModuleRef` vì `BankTransactionsCoreModule` đã
 * import module này.
 */
@Injectable()
export class CashflowPartnerJournalService {
  private readonly logger = new Logger(CashflowPartnerJournalService.name);

  constructor(private readonly moduleRef: ModuleRef) {}

  async refresh(voucherIds: string[]): Promise<void> {
    if (!voucherIds.length) return;
    const accounting = this.moduleRef.get(TransactionAccountingService, {
      strict: false,
    });
    for (const id of new Set(voucherIds)) {
      try {
        await accounting.refreshJournalEntriesForBankTransaction(id);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        this.logger.warn(`Không làm mới được bút toán ${id}: ${reason}`);
      }
    }
  }
}

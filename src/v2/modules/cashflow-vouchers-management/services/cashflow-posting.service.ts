import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';

import { AccountingCoreService } from '@/accounting-core/services/accounting-core.service';
import { applyVoucherBranchScope } from '@/v2/core/cashflow-vouchers-core';

import type { PostCashflowManagementDto } from '../dto/cashflow-posting.dto';
import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import {
  type CashflowPosting,
  cleanPostingLines,
  type PostingEntryLike,
  summarizePosting,
} from '../helpers/cashflow-posting.helper';
import { LegacyBankTransactionMirrorService } from '../legacy/legacy-bank-transaction-mirror.service';

/**
 * Hạch toán tay dòng tiền v2. Bút toán gắn theo nguồn (`source_id` = id dòng tiền, `source_type` = BANK/CASH),
 * cùng khóa với V1 nên hai bên thấy chung một bút toán. Chia bình quân theo `branchIds` của dòng.
 * Độc lập với link hóa đơn: link không sinh bút toán, hạch toán không đụng link.
 */
@Injectable()
export class CashflowPostingService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly accounting: AccountingCoreService,
    private readonly mirror: LegacyBankTransactionMirrorService,
  ) {}

  getPosting(id: string, branchId?: string): Promise<CashflowPosting> {
    return this.dataSource.transaction((manager) =>
      this.read(manager, id, branchId, false),
    );
  }

  post(
    id: string,
    dto: PostCashflowManagementDto,
    branchId?: string,
  ): Promise<CashflowPosting> {
    const lines = cleanPostingLines(dto.lines);
    return this.dataSource.transaction(async (manager) => {
      const row = await this.load(manager, id, branchId, true);
      const accountIds = [...new Set(lines.map((l) => l.accountId))];
      const found = (await manager.query(
        'SELECT id FROM erp_chart_of_accounts WHERE id = ANY($1::uuid[]) AND is_deleted = false',
        [accountIds],
      )) as unknown[];
      if (found.length !== accountIds.length) {
        throw new BadRequestException(
          'Có tài khoản không tồn tại hoặc đã bị xóa. Vui lòng kiểm tra lại.',
        );
      }
      await this.accounting.deleteJournalEntryBySource(
        row.id,
        row.sourceType,
        manager,
      );
      await this.accounting.createJournalEntriesForBranches(
        {
          branchIds: row.branchIds ?? [],
          date: new Date(dto.postingDate ?? row.transDate),
          documentDate: row.transactedAt,
          description:
            dto.description?.trim() ||
            row.note ||
            row.description ||
            row.referenceNumber ||
            '',
          subjectName: row.correspondentName || row.partnerName || undefined,
          sourceType: row.sourceType,
          sourceId: row.id,
          reference: row.referenceNumber ?? undefined,
          isReceipt: Number(row.creditAmount || 0) > 0,
          lines,
        },
        manager,
      );
      if (dto.categoryId !== undefined) {
        row.categoryId = dto.categoryId || null;
        await manager.getRepository(CashflowVoucherManagement).save(row);
        await this.mirror.mirror(manager, [row.id]);
      }
      return this.read(manager, id, branchId, false, row);
    });
  }

  unpost(id: string, branchId?: string): Promise<CashflowPosting> {
    return this.dataSource.transaction(async (manager) => {
      const row = await this.load(manager, id, branchId, true);
      await this.accounting.deleteJournalEntryBySource(
        row.id,
        row.sourceType,
        manager,
      );
      return this.read(manager, id, branchId, false, row);
    });
  }

  /** Đổi chi nhánh của dòng đã ghi sổ thì chia lại bút toán theo chi nhánh mới (gọi trong transaction của lệnh sửa). */
  async reallocate(
    manager: EntityManager,
    row: CashflowVoucherManagement,
  ): Promise<void> {
    const entries = await this.accounting.getJournalEntriesBySource(
      row.id,
      row.sourceType,
      manager,
    );
    if (!entries.length) return;
    await this.accounting.reallocateJournalEntriesBySource(
      row.id,
      row.sourceType,
      row.branchIds ?? [],
      undefined,
      manager,
    );
  }

  private async read(
    manager: EntityManager,
    id: string,
    branchId: string | undefined,
    lock: boolean,
    known?: CashflowVoucherManagement,
  ): Promise<CashflowPosting> {
    const row = known ?? (await this.load(manager, id, branchId, lock));
    const entries = await this.accounting.getJournalEntriesBySource(
      row.id,
      row.sourceType,
      manager,
    );
    return summarizePosting(
      entries as unknown as PostingEntryLike[],
      row.note || row.description || null,
    );
  }

  private async load(
    manager: EntityManager,
    id: string,
    branchId: string | undefined,
    lock: boolean,
  ): Promise<CashflowVoucherManagement> {
    const qb = manager
      .getRepository(CashflowVoucherManagement)
      .createQueryBuilder('v')
      .where('v.id = :id AND v.isDeleted = false', { id });
    if (lock) qb.setLock('pessimistic_write');
    applyVoucherBranchScope(qb, 'v', { branchId }, 'branchId');
    const row = await qb.getOne();
    if (!row) throw new NotFoundException('Không có dòng tiền');
    return row;
  }
}

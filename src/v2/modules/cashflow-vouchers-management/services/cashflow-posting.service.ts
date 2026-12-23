import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import type { DataSource, EntityManager } from 'typeorm';

import { applyVoucherBranchScope } from '@/v2/core/data/cashflow-vouchers';
import { fingerprintSource } from '@/v2/core/flows/posting';
import { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';
import { JournalEntryQueryService } from '@/v2/modules/journal-entries-finance/services/journal-entry-query.service';
import { CashflowPostingSourceAdapter } from '@/v2/modules/posting-flow-finance/adapters/cashflow-posting-source.adapter';

import type { PostCashflowManagementDto } from '../dto/cashflow-posting.dto';
import { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import {
  type CashflowPosting,
  cleanPostingLines,
  summarizePosting,
} from '../helpers/cashflow-posting.helper';

/**
 * Hạch toán tay dòng tiền v2 vào nhật ký chung V2 (`journal_entries_finance`), ở trạng thái chờ duyệt.
 * Không ghi sổ V1. Độc lập với link hóa đơn: link không sinh bút toán, hạch toán không đụng link.
 */
@Injectable()
export class CashflowPostingService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly journal: JournalEntryCommandService,
    private readonly entries: JournalEntryQueryService,
    private readonly sources: CashflowPostingSourceAdapter,
  ) {}

  async getPosting(id: string, branchId?: string): Promise<CashflowPosting> {
    const row = await this.load(this.dataSource.manager, id, branchId, false);
    return this.read(row);
  }

  async post(
    id: string,
    dto: PostCashflowManagementDto,
    branchId?: string,
    actorId: string | null = null,
  ): Promise<CashflowPosting> {
    const lines = cleanPostingLines(dto.lines);
    const posted = await this.dataSource.transaction(async (manager) => {
      const row = await this.load(manager, id, branchId, true);
      const source = await this.sources.load(manager, row.sourceType, row.id);
      if (!source) {
        throw new BadRequestException(
          'Chỉ hạch toán được dòng tiền đã phát sinh và có số tiền.',
        );
      }
      await this.journal.postManual(
        manager,
        {
          ...source,
          date: dto.postingDate?.slice(0, 10) ?? source.date,
          description: dto.description?.trim() || source.description,
        },
        lines.map((l) => ({ ...l, description: l.description ?? '' })),
        // Dấu vân tay của chứng từ gốc: đổi ngày hay diễn giải lúc hạch toán không coi là lệch nguồn.
        fingerprintSource(source),
        actorId,
      );
      if (dto.categoryId !== undefined) {
        row.categoryId = dto.categoryId || null;
        await manager.getRepository(CashflowVoucherManagement).save(row);
      }
      return row;
    });
    return this.read(posted);
  }

  /** Chỉ bỏ bút toán chờ duyệt. Đã duyệt thì phải hủy ở nhật ký chung (quyền duyệt). */
  async unpost(id: string, branchId?: string): Promise<CashflowPosting> {
    const row = await this.dataSource.transaction(async (manager) => {
      const found = await this.load(manager, id, branchId, true);
      const latest = await this.journal.findLatest(
        manager,
        found.sourceType,
        found.id,
      );
      if (latest?.status === 'POSTED') {
        throw new ConflictException(
          'Bút toán đã ghi sổ, hãy hủy ở nhật ký chung.',
        );
      }
      if (latest?.status === 'PENDING') {
        await this.journal.unpostSource(
          manager,
          found.sourceType,
          found.id,
          null,
        );
      }
      return found;
    });
    return this.read(row);
  }

  /**
   * Đổi chi nhánh của dòng đã hạch toán thì chia lại bút toán (gọi trong transaction của lệnh sửa).
   * Vế tiền giữ chi nhánh và Loại sổ của danh mục.
   */
  async reallocate(
    manager: EntityManager,
    row: CashflowVoucherManagement,
  ): Promise<void> {
    const source = await this.sources.load(manager, row.sourceType, row.id);
    return this.journal.reallocate(
      manager,
      row.sourceType,
      row.id,
      row.branchIds ?? [],
      {
        pinnedDimensions: source?.pinnedDimensions ?? [],
        bookTransferAccountId: source?.bookTransferAccountId ?? null,
      },
    );
  }

  private async read(row: CashflowVoucherManagement): Promise<CashflowPosting> {
    return summarizePosting(
      await this.entries.findLiveBySource(row.sourceType, row.id),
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

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Like } from 'typeorm';
import {
  isBalanced,
  type JournalSourceType,
  type PostingDraft,
  type PostingEntryRecord,
  type PostingJournalPort,
  type PostingLine,
  type PostingSource,
  type PostingWarningCode,
} from '@/v2/core/flows/posting';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity';
import type {
  ManualEntryInput,
  UpdateJournalEntryDto,
} from '../dto/update-journal-entry.dto';
import { JournalEntryLineEntity } from '../entities/journal-entry-line.entity';
import { JournalEntryEntity } from '../entities/journal-entry.entity';
import {
  entryNoPrefix,
  linesSignature,
  type BookDimensions,
  booksOf,
  mergeLines,
  withoutBookTransfers,
  splitLinesByBranch,
  totalDebit,
} from '../helpers/journal-entry.helper';
import {
  JournalDimensionLookupService,
  withDimensionWarning,
} from './journal-dimension-lookup.service';

/** Nơi ghi duy nhất của `journal_entries_finance` và dòng của nó. */
@Injectable()
export class JournalEntryCommandService implements PostingJournalPort {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly dimensions: JournalDimensionLookupService,
  ) {}

  async findLatest(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<PostingEntryRecord | null> {
    const entry = await manager.getRepository(JournalEntryEntity).findOne({
      where: { sourceType, sourceId, isDeleted: false },
      order: { createdAt: 'DESC' },
      lock: { mode: 'pessimistic_write' },
    });
    return entry ? this.record(manager, entry) : null;
  }

  async lockById(
    manager: EntityManager,
    id: string,
  ): Promise<PostingEntryRecord> {
    return this.record(manager, await this.lock(manager, id));
  }

  async createPending(
    manager: EntityManager,
    source: PostingSource,
    draft: PostingDraft,
    actorId: string | null,
    origin: 'AUTO' | 'MANUAL' = 'AUTO',
  ): Promise<string> {
    const repo = manager.getRepository(JournalEntryEntity);
    const { lines, missing } = await this.dimensions.resolve(
      manager,
      booksOf(draft.lines, source),
    );
    const entry = await repo.save(
      repo.create({
        ...this.header(source, draft, lines, missing),
        sourceType: source.sourceType,
        sourceId: source.sourceId,
        status: 'PENDING',
        origin,
        manuallyEdited: origin === 'MANUAL',
        createdBy: actorId,
        extraData: {},
        isDeleted: false,
      }),
    );
    await this.writeLines(manager, entry.id, lines);
    return entry.id;
  }

  async replacePending(
    manager: EntityManager,
    id: string,
    source: PostingSource,
    draft: PostingDraft,
  ): Promise<boolean> {
    const entry = await this.lockPending(manager, id);
    const { lines, missing } = await this.dimensions.resolve(
      manager,
      booksOf(draft.lines, source),
    );
    const current = await this.lines(manager, id);
    const header = this.header(source, draft, lines, missing);
    const same =
      linesSignature(current) === linesSignature(lines) &&
      entry.sourceFingerprint === header.sourceFingerprint &&
      entry.description === header.description &&
      entry.subjectName === header.subjectName &&
      entry.reference === header.reference &&
      !entry.isStale;
    if (same) return false;
    Object.assign(entry, header, { isStale: false });
    await manager.getRepository(JournalEntryEntity).save(entry);
    await this.writeLines(manager, id, lines);
    return true;
  }

  async setStale(
    manager: EntityManager,
    id: string,
    stale: boolean,
  ): Promise<void> {
    await manager
      .getRepository(JournalEntryEntity)
      .update(id, { isStale: stale });
  }

  async approve(
    manager: EntityManager,
    id: string,
    actorId: string | null,
  ): Promise<string> {
    const entry = await this.lockPending(manager, id);
    await this.assertAccounts(
      manager,
      (await this.lines(manager, id)).map((l) => l.accountId),
    );
    const entryNo = await this.nextEntryNo(manager, entry.entryDate);
    await manager.getRepository(JournalEntryEntity).update(id, {
      entryNo,
      status: 'POSTED',
      approvedBy: actorId,
      approvedAt: new Date(),
    });
    return entryNo;
  }

  async reject(
    manager: EntityManager,
    id: string,
    actorId: string | null,
    reason: string | null,
  ): Promise<void> {
    await manager.getRepository(JournalEntryEntity).update(id, {
      status: 'REJECTED',
      rejectedBy: actorId,
      rejectedAt: new Date(),
      statusReason: reason,
    });
  }

  async cancel(
    manager: EntityManager,
    id: string,
    actorId: string | null,
    reason: string | null,
  ): Promise<void> {
    await manager.getRepository(JournalEntryEntity).update(id, {
      status: 'CANCELLED',
      cancelledBy: actorId,
      cancelledAt: new Date(),
      statusReason: reason,
    });
  }

  /** Kế toán sửa bút toán chờ duyệt: từ đây `sync` không ghi đè nữa. */
  update(id: string, dto: UpdateJournalEntryDto): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const entry = await this.lockPending(manager, id);
      if (dto.entryDate) entry.entryDate = dto.entryDate.slice(0, 10);
      if (dto.description !== undefined) entry.description = dto.description;
      if (dto.lines) {
        const lines = await this.cleanLines(manager, dto.lines);
        entry.totalAmount = totalDebit(lines).toFixed(2);
        entry.warnings = await this.remainingWarnings(manager, lines);
        await this.writeLines(manager, id, lines);
      }
      entry.manuallyEdited = true;
      await manager.getRepository(JournalEntryEntity).save(entry);
    });
  }

  softDelete(id: string): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      await this.lockPending(manager, id);
      await manager
        .getRepository(JournalEntryEntity)
        .update(id, { isDeleted: true });
    });
  }

  /**
   * Hạch toán tay một chứng từ: vẫn vào trạng thái chờ duyệt. Thay bút toán chờ duyệt đang có;
   * đã ghi sổ thì phải hủy trước.
   */
  async postManual(
    manager: EntityManager,
    source: PostingSource,
    lines: PostingLine[],
    fingerprint: string,
    actorId: string | null,
  ): Promise<string> {
    const cleaned = await this.cleanLines(manager, lines);
    const draft: PostingDraft = {
      lines: cleaned,
      warnings: await this.remainingWarnings(manager, cleaned),
      fingerprint,
    };
    const latest = await this.findLatest(
      manager,
      source.sourceType,
      source.sourceId,
    );
    if (latest?.status === 'POSTED') {
      throw new ConflictException(
        'Chứng từ đã ghi sổ, hãy hủy bút toán trước khi hạch toán lại.',
      );
    }
    if (latest?.status === 'PENDING') {
      await this.softDeleteIn(manager, latest.id);
    }
    return this.createPending(manager, source, draft, actorId, 'MANUAL');
  }

  /** Bút toán tay không gắn chứng từ (vd số dư đầu kỳ): vào chờ duyệt, duyệt như bút toán thường. */
  createManual(input: ManualEntryInput, actorId: string | null) {
    return this.dataSource.transaction(async (manager) => {
      const lines = await this.cleanLines(manager, input.lines);
      const repo = manager.getRepository(JournalEntryEntity);
      const date = input.entryDate.slice(0, 10);
      const entry = await repo.save(
        repo.create({
          ...{ sourceType: 'MANUAL', sourceId: null, status: 'PENDING' },
          ...{ origin: 'MANUAL', manuallyEdited: true, isDeleted: false },
          ...{ entryDate: date, documentDate: date, createdBy: actorId },
          description: input.description,
          totalAmount: totalDebit(lines).toFixed(2),
          branchIds: [...new Set(lines.flatMap((l) => l.branchId ?? []))],
          warnings: await this.remainingWarnings(manager, lines),
          extraData: input.extraData ?? {},
        }),
      );
      await this.writeLines(manager, entry.id, lines);
      return entry.id;
    });
  }

  /** Gỡ hạch toán của một chứng từ: đã ghi sổ thì hủy, đang chờ duyệt thì bỏ. */
  async unpostSource(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
    actorId: string | null,
  ): Promise<void> {
    const latest = await this.findLatest(manager, sourceType, sourceId);
    if (latest?.status === 'POSTED') {
      await this.cancel(manager, latest.id, actorId, 'Gỡ hạch toán');
    } else if (latest?.status === 'PENDING') {
      await this.softDeleteIn(manager, latest.id);
    }
  }

  /**
   * Chứng từ đổi chi nhánh: chia lại dòng của bút toán còn sống, không đổi số tiền.
   * Dòng ở tài khoản đã tách được chọn lại tài khoản con theo chi nhánh mới; dòng của tài khoản ghim
   * (vế tiền theo danh mục) giữ chi nhánh và cờ hóa đơn ghim, dòng chuyển giữa sổ được tính lại.
   */
  async reallocate(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
    branchIds: string[],
    books: BookDimensions = {},
  ): Promise<void> {
    const latest = await this.findLatest(manager, sourceType, sourceId);
    if (!latest || !['PENDING', 'POSTED'].includes(latest.status)) return;
    const base = await this.dimensions.toBase(manager, latest.lines);
    const { lines, missing } = await this.dimensions.resolve(
      manager,
      booksOf(
        mergeLines(withoutBookTransfers(base, books.bookTransferAccountId)),
        { branchIds, ...books },
      ),
    );
    await this.writeLines(manager, latest.id, lines);
    const repo = manager.getRepository(JournalEntryEntity);
    const entry = await repo.findOne({
      select: { id: true, warnings: true },
      where: { id: latest.id },
    });
    await repo.update(latest.id, {
      branchIds,
      warnings: withDimensionWarning(entry?.warnings ?? [], missing),
    });
  }

  private header(
    source: PostingSource,
    draft: PostingDraft,
    lines: PostingLine[],
    missingChild = false,
  ) {
    return {
      entryDate: source.date,
      documentDate: source.documentDate,
      description: source.description,
      subjectName: source.subjectName?.slice(0, 255) ?? null,
      reference: source.reference?.slice(0, 255) ?? null,
      totalAmount: totalDebit(lines).toFixed(2),
      branchIds: source.branchIds,
      sourceFingerprint: draft.fingerprint,
      warnings: withDimensionWarning(draft.warnings, missingChild),
    };
  }

  private async record(
    manager: EntityManager,
    entry: JournalEntryEntity,
  ): Promise<PostingEntryRecord> {
    return {
      id: entry.id,
      sourceType: entry.sourceType,
      sourceId: entry.sourceId,
      status: entry.status,
      manuallyEdited: entry.manuallyEdited,
      isStale: entry.isStale,
      fingerprint: entry.sourceFingerprint,
      lines: await this.lines(manager, entry.id),
    };
  }

  private async lines(
    manager: EntityManager,
    entryId: string,
  ): Promise<PostingLine[]> {
    const rows = await manager.getRepository(JournalEntryLineEntity).find({
      where: { entryId },
      order: { sort: 'ASC' },
    });
    return rows.map((r) => ({
      accountId: r.accountId,
      debit: Number(r.debit),
      credit: Number(r.credit),
      description: r.description ?? '',
      branchId: r.branchId,
      invoiceFlag: r.invoiceFlag ?? null,
    }));
  }

  private async writeLines(
    manager: EntityManager,
    entryId: string,
    lines: PostingLine[],
  ): Promise<void> {
    const repo = manager.getRepository(JournalEntryLineEntity);
    await repo.delete({ entryId });
    if (!lines.length) return;
    await repo.insert(
      lines.map((l, sort) => ({
        entryId,
        accountId: l.accountId,
        branchId: l.branchId ?? null,
        invoiceFlag: l.invoiceFlag ?? null,
        debit: l.debit.toFixed(2),
        credit: l.credit.toFixed(2),
        description: l.description,
        sort,
      })),
    );
  }

  private async lock(
    manager: EntityManager,
    id: string,
  ): Promise<JournalEntryEntity> {
    const entry = await manager.getRepository(JournalEntryEntity).findOne({
      where: { id, isDeleted: false },
      lock: { mode: 'pessimistic_write' },
    });
    if (!entry) throw new NotFoundException('Không tìm thấy bút toán.');
    return entry;
  }

  private async lockPending(
    manager: EntityManager,
    id: string,
  ): Promise<JournalEntryEntity> {
    const entry = await this.lock(manager, id);
    if (entry.status !== 'PENDING') {
      throw new BadRequestException('Bút toán không ở trạng thái chờ duyệt.');
    }
    return entry;
  }

  private async softDeleteIn(
    manager: EntityManager,
    id: string,
  ): Promise<void> {
    await manager
      .getRepository(JournalEntryEntity)
      .update(id, { isDeleted: true });
  }

  private async cleanLines(
    manager: EntityManager,
    input: {
      accountId: string;
      debit: number;
      credit: number;
      description?: string;
      branchId?: string | null;
      invoiceFlag?: number | null;
    }[],
  ): Promise<PostingLine[]> {
    const raw: PostingLine[] = input.map((l) => ({
      accountId: l.accountId,
      debit: Number(l.debit) || 0,
      credit: Number(l.credit) || 0,
      description: (l.description ?? '').trim(),
      branchId: l.branchId ?? null,
      invoiceFlag: l.invoiceFlag ?? null,
    }));
    const lines = await this.dimensions.alignManual(manager, raw);
    if (lines.some((l) => l.debit > 0 === l.credit > 0)) {
      throw new BadRequestException(
        'Mỗi dòng phải có đúng một vế Nợ hoặc Có lớn hơn 0.',
      );
    }
    if (!isBalanced(lines)) {
      throw new BadRequestException('Tổng Nợ phải bằng Tổng Có.');
    }
    await this.assertAccounts(
      manager,
      lines.map((l) => l.accountId),
    );
    return lines;
  }

  private async assertAccounts(
    manager: EntityManager,
    accountIds: string[],
  ): Promise<void> {
    const ids = [...new Set(accountIds)];
    const found = await manager.getRepository(ChartOfAccount).count({
      where: { id: In(ids), isDeleted: false, isActive: true },
    });
    if (found !== ids.length) {
      throw new BadRequestException(
        'Có tài khoản không tồn tại, đã xóa hoặc đã ngừng dùng.',
      );
    }
  }

  private async remainingWarnings(
    manager: EntityManager,
    lines: PostingLine[],
  ): Promise<PostingWarningCode[]> {
    const temp = await manager.getRepository(ChartOfAccount).count({
      where: {
        id: In(lines.map((l) => l.accountId)),
        accountCode: Like('T0%'),
      },
    });
    return temp > 0 ? ['TEMP_ACCOUNT'] : [];
  }

  /** `NKC-yyyymmdd-NNNN`. Khóa theo ngày để hai lượt duyệt không lấy cùng số. */
  private async nextEntryNo(
    manager: EntityManager,
    entryDate: string,
  ): Promise<string> {
    const prefix = entryNoPrefix(entryDate);
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [prefix]);
    const [{ last }] = (await manager.query(
      `SELECT coalesce(max(substring("entry_no" from '[0-9]+$')::int), 0) AS "last"
         FROM "journal_entries_finance" WHERE "entry_no" LIKE $1`,
      [`${prefix}-%`],
    )) as { last: number }[];
    return `${prefix}-${String(Number(last) + 1).padStart(4, '0')}`;
  }
}

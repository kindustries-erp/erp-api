import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import {
  bookOf,
  PAIR_POSTED_MESSAGE,
  BOOK_TRANSFER_DESCRIPTION,
  type JournalSourceType,
  type PostingDraft,
  type PostingEntryRecord,
  type PostingJournalPort,
  type PostingLine,
  type PostingSource,
  type PostingWarningCode,
} from '@/v2/core/flows/posting';
import type {
  ManualEntryInput,
  UpdateJournalEntryDto,
} from '../dto/update-journal-entry.dto';
import { JournalEntryEntity } from '../entities/journal-entry.entity';
import {
  readJournalEntryLines,
  writeJournalEntryLines,
} from '../helpers/journal-entry-lines.writer';
import {
  assertActiveAccounts,
  assertPending,
  assertSingleBook,
  cleanManualLines,
  nextEntryNo,
  remainingWarnings,
} from '../helpers/journal-entry-checks.helper';
import {
  linesSignature,
  type BookDimensions,
  booksOf,
  mergeLines,
  partitionDraft,
  withoutBookTransfers,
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
    book?: number | null,
  ): Promise<PostingEntryRecord | null> {
    const entry = await manager.getRepository(JournalEntryEntity).findOne({
      where: {
        ...{ sourceType, sourceId, isDeleted: false },
        ...(book === undefined ? {} : { invoiceFlag: book ?? IsNull() }),
      },
      order: { createdAt: 'DESC' },
      lock: { mode: 'pessimistic_write' },
    });
    return entry ? this.record(manager, entry) : null;
  }

  async findLive(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<PostingEntryRecord[]> {
    const entries = await manager.getRepository(JournalEntryEntity).find({
      where: {
        ...{ sourceType, sourceId, isDeleted: false },
        status: In(['PENDING', 'POSTED']),
      },
      order: { invoiceFlag: 'DESC', createdAt: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
    return Promise.all(entries.map((e) => this.record(manager, e)));
  }

  /** Trạng thái chung của các bút toán còn sống của chứng từ: có cái đã ghi sổ thì là `POSTED`. */
  async liveStatus(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
  ): Promise<'POSTED' | 'PENDING' | null> {
    const live = await this.findLive(manager, sourceType, sourceId);
    if (live.some((e) => e.status === 'POSTED')) return 'POSTED';
    return live.length ? 'PENDING' : null;
  }

  partition(
    source: PostingSource,
    draft: PostingDraft,
    bookTransferId: string | null,
  ): PostingDraft[] {
    return partitionDraft(draft, source, bookTransferId);
  }

  async discard(manager: EntityManager, id: string): Promise<void> {
    await this.lockPending(manager, id);
    await this.softDeleteIn(manager, id);
  }

  async lockById(
    manager: EntityManager,
    id: string,
  ): Promise<PostingEntryRecord> {
    return this.record(manager, await this.lock(manager, id));
  }

  async findPair(
    manager: EntityManager,
    id: string,
  ): Promise<PostingEntryRecord[]> {
    // Đọc nguồn trước, khóa cả cặp theo một thứ tự: hai người thao tác hai bút toán cặp không chờ vòng nhau.
    const ref = await manager.getRepository(JournalEntryEntity).findOne({
      select: { id: true, sourceType: true, sourceId: true },
      where: { id, isDeleted: false },
    });
    const live = ref?.sourceId
      ? await this.findLive(manager, ref.sourceType, ref.sourceId)
      : [];
    const own =
      live.find((e) => e.id === id) ?? (await this.lockById(manager, id));
    return [own, ...live.filter((e) => e.id !== id)];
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
      draft.booked ? draft.lines : booksOf(draft.lines, source),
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
    await writeJournalEntryLines(manager, entry.id, lines);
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
      draft.booked ? draft.lines : booksOf(draft.lines, source),
    );
    const current = await readJournalEntryLines(manager, id, entry.partnerId);
    const header = this.header(source, draft, lines, missing);
    const same =
      linesSignature(current) === linesSignature(lines) &&
      entry.sourceFingerprint === header.sourceFingerprint &&
      entry.invoiceFlag === header.invoiceFlag &&
      entry.description === header.description &&
      entry.subjectName === header.subjectName &&
      (entry.partnerId ?? null) === header.partnerId &&
      entry.reference === header.reference &&
      !entry.isStale;
    if (same) return false;
    Object.assign(entry, header, { isStale: false });
    await manager.getRepository(JournalEntryEntity).save(entry);
    await writeJournalEntryLines(manager, id, lines);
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
    await assertActiveAccounts(
      manager,
      (await readJournalEntryLines(manager, id)).map((l) => l.accountId),
    );
    const entryNo = await nextEntryNo(manager, entry.entryDate);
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
        const lines = await cleanManualLines(
          manager,
          this.dimensions,
          dto.lines,
        );
        assertSingleBook(lines, entry.invoiceFlag);
        entry.invoiceFlag ??= bookOf(lines);
        entry.totalAmount = totalDebit(lines).toFixed(2);
        entry.warnings = await remainingWarnings(manager, lines);
        await writeJournalEntryLines(manager, id, lines);
      }
      entry.manuallyEdited = true;
      await manager.getRepository(JournalEntryEntity).save(entry);
    });
  }

  /** Xóa bút toán chờ duyệt cùng bút toán cặp đang chờ; cặp đã ghi sổ thì phải hủy trước. */
  softDelete(id: string): Promise<void> {
    return this.dataSource.transaction(async (manager) => {
      const pair = await this.findPair(manager, id);
      assertPending(pair[0].status);
      if (pair.some((e) => e.status === 'POSTED')) {
        throw new BadRequestException(PAIR_POSTED_MESSAGE);
      }
      for (const entry of pair) await this.softDeleteIn(manager, entry.id);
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
    const cleaned = await cleanManualLines(manager, this.dimensions, lines);
    const draft: PostingDraft = {
      lines: cleaned,
      warnings: await remainingWarnings(manager, cleaned),
      fingerprint,
    };
    const live = await this.findLive(
      manager,
      source.sourceType,
      source.sourceId,
    );
    if (live.some((e) => e.status === 'POSTED')) {
      throw new ConflictException(
        'Chứng từ đã ghi sổ, hãy hủy bút toán trước khi hạch toán lại.',
      );
    }
    for (const entry of live) await this.softDeleteIn(manager, entry.id);
    // Dòng nằm ở hai sổ thì mỗi sổ một bút toán; trả bút toán đầu (sổ có hóa đơn nếu có).
    const ids: string[] = [];
    for (const part of partitionDraft(draft, source)) {
      ids.push(
        await this.createPending(manager, source, part, actorId, 'MANUAL'),
      );
    }
    return ids[0];
  }

  /** Bút toán tay không gắn chứng từ (vd số dư đầu kỳ): vào chờ duyệt, duyệt như bút toán thường. */
  createManual(input: ManualEntryInput, actorId: string | null) {
    return this.dataSource.transaction(async (manager) => {
      const lines = await cleanManualLines(
        manager,
        this.dimensions,
        input.lines,
      );
      assertSingleBook(lines);
      const repo = manager.getRepository(JournalEntryEntity);
      const date = input.entryDate.slice(0, 10);
      const entry = await repo.save(
        repo.create({
          ...{ sourceType: 'MANUAL', sourceId: null, status: 'PENDING' },
          ...{ origin: 'MANUAL', manuallyEdited: true, isDeleted: false },
          ...{ entryDate: date, documentDate: date, createdBy: actorId },
          description: input.description,
          totalAmount: totalDebit(lines).toFixed(2),
          invoiceFlag: bookOf(lines),
          branchIds: [...new Set(lines.flatMap((l) => l.branchId ?? []))],
          warnings: await remainingWarnings(manager, lines),
          extraData: input.extraData ?? {},
        }),
      );
      await writeJournalEntryLines(manager, entry.id, lines);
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
    for (const entry of await this.findLive(manager, sourceType, sourceId)) {
      if (entry.status === 'POSTED') {
        await this.cancel(manager, entry.id, actorId, 'Gỡ hạch toán');
      } else {
        await this.softDeleteIn(manager, entry.id);
      }
    }
  }

  /**
   * Chứng từ đổi chi nhánh: chia lại dòng của bút toán còn sống, không đổi số tiền.
   * Dòng ở tài khoản đã tách được chọn lại tài khoản con theo chi nhánh mới; dòng của tài khoản ghim
   * (vế tiền theo danh mục) giữ chi nhánh và cờ ghim. Bút toán cặp tính lại cùng nhau để cân dòng chuyển sổ.
   */
  async reallocate(
    manager: EntityManager,
    sourceType: JournalSourceType,
    sourceId: string,
    branchIds: string[],
    books: BookDimensions = {},
  ): Promise<void> {
    const live = await this.findLive(manager, sourceType, sourceId);
    if (!live.length) return;
    const base = await this.dimensions.toBase(
      manager,
      live.flatMap((e) => e.lines),
    );
    const transferId =
      books.bookTransferAccountId ??
      base.find((l) => l.description === BOOK_TRANSFER_DESCRIPTION)?.accountId;
    const { lines, missing } = await this.dimensions.resolve(
      manager,
      booksOf(mergeLines(withoutBookTransfers(base, transferId)), {
        branchIds,
        ...books,
        bookTransferAccountId: transferId,
      }),
    );
    const repo = manager.getRepository(JournalEntryEntity);
    // Dòng rơi vào sổ chưa có bút toán: không ghi thiếu dòng, đánh dấu lệch để đồng bộ dựng lại theo sổ.
    const covered = new Set(live.map((e) => e.invoiceFlag));
    if (
      !covered.has(null) &&
      lines.some((l) => !covered.has(l.invoiceFlag ?? null))
    ) {
      await repo.update({ id: In(live.map((e) => e.id)) }, { isStale: true });
      return;
    }
    for (const entry of live) {
      const own =
        entry.invoiceFlag === null
          ? lines
          : lines.filter((l) => l.invoiceFlag === entry.invoiceFlag);
      await writeJournalEntryLines(manager, entry.id, own);
      const saved = await repo.findOne({
        select: { id: true, warnings: true },
        where: { id: entry.id },
      });
      await repo.update(entry.id, {
        branchIds,
        totalAmount: totalDebit(own).toFixed(2),
        warnings: withDimensionWarning(saved?.warnings ?? [], missing),
      });
    }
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
      partnerId: source.partnerId ?? null,
      reference: source.reference?.slice(0, 255) ?? null,
      totalAmount: totalDebit(lines).toFixed(2),
      invoiceFlag: draft.booked ? (draft.invoiceFlag ?? null) : bookOf(lines),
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
      invoiceFlag: entry.invoiceFlag ?? null,
      lines: await readJournalEntryLines(manager, entry.id, entry.partnerId),
    };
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
    assertPending(entry.status);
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
}

import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Invoice } from '../entities/invoice.entity';
import { InvoiceItem } from '../entities/invoice-item.entity';
import { CreateInvoiceDto } from '../dto/create-invoice.dto';
import { UpdateInvoiceDto } from '../dto/update-invoice.dto';
import {
  assertValidExtraData,
  mergeExtraData,
} from '@/v2/core/platform/base/helpers/extra-data.util';
import {
  assertNotMatched,
  changesMatchedValue,
} from '../helpers/invoice-match-guard.helper';
import { toInvoiceEntityFields } from '../helpers/invoice.mapper';
import {
  primaryBranchId,
  resolveBranchIds,
  sameBranchIds,
} from '../helpers/invoice-branch.helper';
import { buildInvoiceItems } from '../helpers/invoice-items.helper';
import { extractInvoiceMetadata } from '../helpers/invoice-metadata.helper';
import { normalizeInvoiceNo } from '../helpers/invoice-no.helper';
import { INVOICE_MESSAGES } from '../invoice-messages';
import { JournalEntryCommandService } from '@/v2/modules/journal-entries-finance/services/journal-entry-command.service';

/** Ghi dữ liệu: tạo, cập nhật, xóa mềm, và thao tác hàng loạt. Việc kiểm tra tồn tại do Facade đảm nhiệm. */
/** Kiểm `extraData` của hóa đơn và từng dòng trước khi mở transaction. */
function assertInvoiceExtraData(
  header: unknown,
  items: Array<{ extraData?: Record<string, unknown> }> | undefined,
): void {
  if (header !== undefined) assertValidExtraData(header);
  items?.forEach((item) => {
    if (item.extraData !== undefined) assertValidExtraData(item.extraData);
  });
}

@Injectable()
export class FinanceInvoiceCommandService {
  constructor(
    @InjectRepository(Invoice)
    private readonly repo: Repository<Invoice>,
    @InjectRepository(InvoiceItem)
    private readonly itemRepo: Repository<InvoiceItem>,
    private readonly dataSource: DataSource,
    private readonly journal: JournalEntryCommandService,
  ) {}

  /** Tạo hóa đơn và các dòng hàng trong cùng một transaction. */
  async create(
    dto: CreateInvoiceDto,
    createdBy: string | null,
  ): Promise<Invoice> {
    assertInvoiceExtraData(dto.extraData, dto.items);
    return this.dataSource.transaction(async (manager) => {
      const branchIds = resolveBranchIds(dto) ?? [];
      const entity = manager.create(Invoice, {
        ...toInvoiceEntityFields(dto),
        branchIds,
        branchId: primaryBranchId(branchIds),
        invoiceNoNormalized: normalizeInvoiceNo(dto.invoiceNo),
        createdBy,
        isDeleted: false,
        extraData: dto.extraData ?? {},
      });
      applyInvoiceMetadata(entity, dto.items ?? []);

      const saved = await manager.save(Invoice, entity);
      if (dto.items?.length) {
        const rows = buildInvoiceItems(dto.items, {
          direction: saved.direction,
          sellerName: saved.sellerName,
          sellerTaxCode: saved.sellerTaxCode,
        });
        await manager.save(
          InvoiceItem,
          rows.map((row) =>
            manager.create(InvoiceItem, { ...row, invoiceId: saved.id }),
          ),
        );
      }
      return saved;
    });
  }

  /**
   * Cập nhật một phần. Nếu gửi `items`, thay toàn bộ dòng hàng (xóa rồi tạo lại) và giữ mã cũ theo diễn giải.
   * Đã ghi sổ (nhật ký V2 hoặc bút toán V1 cũ) thì không đổi được chi nhánh;
   * đang chờ duyệt thì bút toán được chia lại theo chi nhánh mới.
   */
  async update(entity: Invoice, dto: UpdateInvoiceDto): Promise<Invoice> {
    assertInvoiceExtraData(dto.extraData, dto.items);
    return this.dataSource.transaction(async (manager) => {
      if (changesMatchedValue(entity, dto))
        await assertNotMatched(manager, entity.id);
      const nextBranchIds = resolveBranchIds(dto);
      const branchChanged =
        nextBranchIds !== undefined &&
        !sameBranchIds(nextBranchIds, entity.branchIds ?? []);
      if (branchChanged) {
        const live = await this.journal.liveStatus(
          manager,
          'INVOICE',
          entity.id,
        );
        if (entity.postingStatus === 'POSTED' || live === 'POSTED') {
          throw new BadRequestException(INVOICE_MESSAGES.BRANCH_LOCKED_POSTED);
        }
        entity.branchIds = nextBranchIds;
        entity.branchId = primaryBranchId(nextBranchIds);
      }

      Object.assign(entity, toInvoiceEntityFields(dto));
      if (dto.extraData !== undefined) {
        entity.extraData = mergeExtraData(entity.extraData, dto.extraData);
      }
      if (dto.invoiceNo !== undefined) {
        entity.invoiceNoNormalized = normalizeInvoiceNo(dto.invoiceNo);
      }

      const existingItems = await manager.find(InvoiceItem, {
        where: { invoiceId: entity.id },
      });
      let itemsForMetadata: { description?: string | null }[] = existingItems;
      if (dto.items !== undefined) {
        const rows = buildInvoiceItems(
          dto.items,
          {
            direction: entity.direction,
            sellerName: entity.sellerName,
            sellerTaxCode: entity.sellerTaxCode,
          },
          existingItems,
        );
        await manager.delete(InvoiceItem, { invoiceId: entity.id });
        if (rows.length) {
          await manager.save(
            InvoiceItem,
            rows.map((row) =>
              manager.create(InvoiceItem, { ...row, invoiceId: entity.id }),
            ),
          );
        }
        itemsForMetadata = rows;
      }

      applyInvoiceMetadata(entity, itemsForMetadata);
      const saved = await manager.save(Invoice, entity);
      if (branchChanged) {
        await this.journal.reallocate(
          manager,
          'INVOICE',
          saved.id,
          saved.branchIds ?? [],
        );
      }
      return saved;
    });
  }

  /** Đã ghi sổ thì phải hủy bút toán trước; bút toán chờ duyệt bị bỏ cùng hóa đơn. */
  softDelete(entity: Invoice): Promise<Invoice> {
    return this.dataSource.transaction(async (manager) => {
      await assertNotMatched(manager, entity.id);
      const live = await this.journal.liveStatus(manager, 'INVOICE', entity.id);
      if (live === 'POSTED') {
        throw new BadRequestException(INVOICE_MESSAGES.DELETE_LOCKED_POSTED);
      }
      if (live === 'PENDING') {
        await this.journal.unpostSource(manager, 'INVOICE', entity.id, null);
      }
      entity.isDeleted = true;
      return manager.save(Invoice, entity);
    });
  }

  /**
   * Gán cùng một danh sách chi nhánh cho nhiều hóa đơn. Hóa đơn đã ghi sổ bị bỏ qua và trả về trong `skipped`.
   * Chi nhánh phải được kiểm tra tồn tại trước ở Facade.
   */
  async bulkSetBranch(
    ids: string[],
    branchIds: string[],
  ): Promise<{ updated: number; ids: string[]; skipped: string[] }> {
    if (ids.length === 0) return { updated: 0, ids: [], skipped: [] };

    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Invoice);
      const targets = await repo.find({
        where: { id: In(ids), isDeleted: false },
        select: ['id', 'postingStatus'],
      });
      const skipped: string[] = [];
      const updatable: string[] = [];
      for (const invoice of targets) {
        const live = await this.journal.liveStatus(
          manager,
          'INVOICE',
          invoice.id,
        );
        const posted = invoice.postingStatus === 'POSTED' || live === 'POSTED';
        (posted ? skipped : updatable).push(invoice.id);
      }

      if (updatable.length) {
        await repo.update(
          { id: In(updatable) },
          { branchIds, branchId: primaryBranchId(branchIds) },
        );
        for (const id of updatable) {
          await this.journal.reallocate(manager, 'INVOICE', id, branchIds);
        }
      }
      return { updated: updatable.length, ids: updatable, skipped };
    });
  }

  /**
   * Gán cùng một phân loại cho nhiều hóa đơn. Được cả với hóa đơn đã ghi sổ: phân loại không sửa
   * bút toán đã duyệt, lần tạo bút toán sau chỉ đánh dấu lệch nguồn.
   */
  async bulkSetCategory(
    ids: string[],
    categoryId: string | null,
  ): Promise<{ updated: number; ids: string[] }> {
    const targets = await this.repo.find({
      where: { id: In(ids), isDeleted: false },
      select: ['id'],
    });
    const validIds = targets.map((invoice) => invoice.id);
    if (validIds.length) {
      await this.repo.update({ id: In(validIds) }, { categoryId });
    }
    return { updated: validIds.length, ids: validIds };
  }

  /** Đổi mục đích, ghi chú của một hóa đơn trong transaction của nơi gọi (đối soát web). Trường không truyền thì giữ. */
  async updateLabelsWithin(
    manager: EntityManager,
    id: string,
    labels: { categoryId?: string | null; notes?: string | null },
  ): Promise<void> {
    const result = await manager
      .getRepository(Invoice)
      .update({ id, isDeleted: false }, labels);
    if (!result.affected) {
      throw new NotFoundException(INVOICE_MESSAGES.NOT_FOUND);
    }
  }

  /** Đặt ghi chú cho nhiều hóa đơn. Chuỗi rỗng được lưu thành null. */
  async bulkSetNotes(
    ids: string[],
    notes: string | null,
  ): Promise<{ updated: number; ids: string[] }> {
    if (ids.length === 0) return { updated: 0, ids: [] };

    const targets = await this.repo.find({
      where: { id: In(ids), isDeleted: false },
      select: ['id'],
    });
    const validIds = targets.map((invoice) => invoice.id);
    if (validIds.length) {
      await this.repo.update({ id: In(validIds) }, { notes: notes || null });
    }
    return { updated: validIds.length, ids: validIds };
  }
}

/** Trích mã lệnh quyết toán và biển số từ diễn giải, ghi đè giá trị cũ khi có khớp. */
function applyInvoiceMetadata(
  entity: Invoice,
  items: { description?: string | null }[],
): void {
  const meta: {
    description: string | null;
    notes: string | null;
    settlementOrder: string | null;
    licensePlate: string | null;
    items: { description?: string | null }[];
  } = {
    description: entity.description,
    notes: entity.notes,
    settlementOrder: entity.settlementOrder,
    licensePlate: entity.licensePlate,
    items,
  };
  extractInvoiceMetadata(meta);
  entity.settlementOrder = meta.settlementOrder;
  entity.licensePlate = meta.licensePlate;
}

export { FinanceInvoiceCommandService as InvoiceCommandService };

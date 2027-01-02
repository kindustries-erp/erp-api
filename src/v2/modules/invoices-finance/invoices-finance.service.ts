import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Invoice } from './entities/invoice.entity';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { QueryInvoiceDto } from './dto/query-invoice.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';
import { toInvoiceListItem, toInvoiceResponse } from './helpers/invoice.mapper';
import { resolveBranchIds } from './helpers/invoice-branch.helper';
import { INVOICE_MESSAGES } from './invoice-messages';
import { InvoiceCommandService } from './services/finance-invoice-command.service';
import {
  InvoiceQueryService,
  type InvoiceCategoryRef,
} from './services/finance-invoice-query.service';
import { InvoiceRelationQueryService } from './services/invoice-relation-query.service';
import { InvoiceSuggestionService } from './services/invoice-suggestion.service';
import { R2Service } from '@/r2/r2.service';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { JournalEntryQueryService } from '@/v2/modules/journal-entries-finance/services/journal-entry-query.service';
import type { SuggestedAccounting } from '@/v2/core/data/chart-of-accounts';
import { invoicePurposeGroupOf } from '@/v2/modules/posting-rules-finance/helpers/invoice-purpose-group';
import { InvoicePurposeService } from '@/v2/modules/posting-rules-finance/services/invoice-purpose.service';
import { toPaginatedResult } from '@/common/utils/paginated-result';

/** Facade của module: điều phối query/command và luôn trả response DTO, không lộ entity. */
@Injectable()
export class FinanceInvoicesService {
  private readonly logger = new Logger(FinanceInvoicesService.name);

  constructor(
    private readonly query: InvoiceQueryService,
    private readonly command: InvoiceCommandService,
    private readonly r2: R2Service,
    private readonly suggestion: InvoiceSuggestionService,
    private readonly journal: JournalEntryQueryService,
    private readonly bus: FlowEventBus,
    private readonly relations: InvoiceRelationQueryService,
    private readonly purposes: InvoicePurposeService,
  ) {}

  /** Mục đích hóa đơn kèm tài khoản theo quy tắc hạch toán. */
  async findPurposes() {
    return {
      message: INVOICE_MESSAGES.FETCHED,
      data: await this.purposes.list(),
    };
  }

  async findAll(dto: QueryInvoiceDto, scopeBranchId?: string) {
    const page = await this.query.findAll(dto, scopeBranchId);
    const [branches, suggestions, posting, categories, relations] =
      await Promise.all([
        this.query.findBranches(page.items),
        this.suggestion.suggestFor(page.items),
        this.postingStates(page.items.map((item) => item.id)),
        this.query.findCategories(page.items),
        this.relations.findFor(page.items),
      ]);
    return toPaginatedResult(
      page.items.map((item) => ({
        ...toInvoiceListItem(item, branches),
        ...categoryFields(item, categories),
        categoryGroup: categoryGroupOf(item, suggestions.get(item.id)),
        ...relations.get(item.id),
        suggestedAccounting: suggestions.get(item.id) ?? null,
        postingStatus: posting(item.id),
      })),
      page.page,
      page.pageSize,
      page.total,
      page.summaries,
      { excludedInvoices: page.excluded },
    );
  }

  findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters?: string,
    scopeBranchId?: string,
  ) {
    return this.query.findColumnOptions(
      column,
      search,
      page,
      pageSize,
      filters,
      scopeBranchId,
    );
  }

  getStats(scopeBranchId?: string) {
    return this.query.getStats(new Date(), scopeBranchId);
  }

  async findOne(id: string) {
    const entity = await this.requireById(id);
    const [
      items,
      amounts,
      branches,
      suggestions,
      posting,
      categories,
      relations,
    ] = await Promise.all([
      this.query.findItems(id),
      this.query.findAmounts(id),
      this.query.findBranches([entity]),
      this.suggestion.suggestFor([entity]),
      this.postingStates([id]),
      this.query.findCategories([entity]),
      this.relations.findFor([entity]),
    ]);
    return {
      message: INVOICE_MESSAGES.FETCHED,
      data: {
        ...toInvoiceResponse(entity, items, branches),
        ...amounts,
        ...categoryFields(entity, categories),
        categoryGroup: categoryGroupOf(entity, suggestions.get(entity.id)),
        ...relations.get(entity.id),
        suggestedAccounting: suggestions.get(entity.id) ?? null,
        postingStatus: posting(entity.id),
      },
    };
  }

  async create(dto: CreateInvoiceDto, userId?: string) {
    await this.assertBranchesExist(resolveBranchIds(dto));
    await this.assertCategory(dto.categoryId);
    const entity = await this.command.create(dto, userId ?? null);
    await this.publishChanged([entity.id]);
    const branches = await this.query.findBranches([entity]);
    return {
      message: INVOICE_MESSAGES.CREATED,
      data: toInvoiceResponse(entity, undefined, branches),
    };
  }

  async update(id: string, dto: UpdateInvoiceDto) {
    const entity = await this.requireById(id);
    await this.assertBranchesExist(resolveBranchIds(dto));
    // Danh mục đã ngừng dùng mà hóa đơn đang gắn thì vẫn lưu lại được.
    if (dto.categoryId !== entity.categoryId) {
      await this.assertCategory(dto.categoryId);
    }
    const saved = await this.command.update(entity, dto);
    await this.publishChanged([id]);
    const [branches, posting, categories] = await Promise.all([
      this.query.findBranches([saved]),
      this.postingStates([id]),
      this.query.findCategories([saved]),
    ]);
    return {
      message: INVOICE_MESSAGES.UPDATED,
      data: {
        ...toInvoiceResponse(saved, undefined, branches),
        ...categoryFields(saved, categories),
        postingStatus: posting(id),
      },
    };
  }

  /** Chỉ xóa hóa đơn nháp (quy tắc v1). Sau khi xóa mềm, dọn file XML trên R2; lỗi R2 chỉ ghi log. */
  async remove(id: string) {
    const entity = await this.requireById(id);
    if (entity.status !== 'DRAFT') {
      throw new BadRequestException(INVOICE_MESSAGES.DELETE_NOT_DRAFT);
    }
    const saved = await this.command.softDelete(entity);
    if (saved.xmlFileKey) {
      try {
        await this.r2.deleteObject(saved.xmlFileKey);
      } catch (err) {
        this.logger.warn(
          `Failed to delete XML file from R2 for invoice ${id}: ${(err as Error).message}`,
        );
      }
    }
    return {
      message: INVOICE_MESSAGES.DELETED,
      data: toInvoiceResponse(saved),
    };
  }

  async bulkSetBranch(ids: string[], branchIds: string[]) {
    const unique = [...new Set(branchIds)];
    await this.assertBranchesExist(unique);
    const result = await this.command.bulkSetBranch(ids, unique);
    return { message: INVOICE_MESSAGES.BULK_UPDATED, data: result };
  }

  async bulkSetCategory(ids: string[], categoryId: string | null) {
    await this.assertCategory(categoryId);
    const result = await this.command.bulkSetCategory(ids, categoryId);
    await this.publishChanged(result.ids);
    return { message: INVOICE_MESSAGES.BULK_UPDATED, data: result };
  }

  async bulkSetNotes(ids: string[], notes: string | null) {
    const result = await this.command.bulkSetNotes(ids, notes);
    return { message: INVOICE_MESSAGES.BULK_UPDATED, data: result };
  }

  /** Gọi sau khi lưu: hạch toán tự sinh hoặc dựng lại bút toán chờ duyệt của các hóa đơn vừa đổi. */
  private publishChanged(ids: string[]): Promise<void> {
    return this.bus.publish([
      { type: 'DOCUMENT_CHANGED', scope: 'INVOICE', ids, actorId: null },
    ]);
  }

  /** Trạng thái ghi sổ theo nhật ký chung V2: `UNPOSTED`, `PENDING` hoặc `POSTED`. */
  private async postingStates(ids: string[]): Promise<(id: string) => string> {
    const live = await this.journal.liveStatusBySources('INVOICE', ids);
    return (id) => live.get(id)?.status ?? 'UNPOSTED';
  }

  private async requireById(id: string): Promise<Invoice> {
    const entity = await this.query.findById(id);
    if (!entity) {
      throw new NotFoundException(INVOICE_MESSAGES.NOT_FOUND);
    }
    return entity;
  }

  private async assertCategory(categoryId?: string | null): Promise<void> {
    if (!categoryId) return;
    if (!(await this.query.isSelectableCategory(categoryId))) {
      throw new BadRequestException(INVOICE_MESSAGES.CATEGORY_NOT_FOUND);
    }
  }

  /** Mọi chi nhánh được gán phải còn hoạt động, nếu không thì từ chối. */
  private async assertBranchesExist(
    branchIds: string[] | undefined,
  ): Promise<void> {
    if (!branchIds?.length) return;
    const found = await this.query.findExistingBranchIds(branchIds);
    if (found.length !== new Set(branchIds).size) {
      throw new BadRequestException(INVOICE_MESSAGES.BRANCH_NOT_FOUND);
    }
  }
}

function categoryFields(
  entity: Pick<Invoice, 'categoryId'>,
  categories: ReadonlyMap<string, InvoiceCategoryRef>,
): { categoryCode?: string; categoryName?: string } {
  const found = entity.categoryId
    ? categories.get(entity.categoryId)
    : undefined;
  return { categoryCode: found?.code, categoryName: found?.name };
}

/** Chưa chọn mục đích, hoặc mục đích chưa khai quy tắc cho chiều này, thì không có phân loại. */
function categoryGroupOf(
  entity: Pick<Invoice, 'categoryId' | 'direction'>,
  suggestion: SuggestedAccounting | null | undefined,
) {
  if (!entity.categoryId || !suggestion || suggestion.isFallback) return null;
  const account =
    entity.direction === 'IN' ? suggestion.debit : suggestion.credit;
  return account ? invoicePurposeGroupOf(account.code) : null;
}

export { FinanceInvoicesService as InvoicesService };

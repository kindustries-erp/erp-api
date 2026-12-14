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
import { InvoiceQueryService } from './services/finance-invoice-query.service';
import { InvoiceSuggestionService } from './services/invoice-suggestion.service';
import { R2Service } from '@/r2/r2.service';
import { JournalEntryQueryService } from '@/v2/modules/journal-entries-finance/services/journal-entry-query.service';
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
  ) {}

  async findAll(dto: QueryInvoiceDto) {
    const page = await this.query.findAll(dto);
    const [branches, suggestions, posting] = await Promise.all([
      this.query.findBranches(page.items),
      this.suggestion.suggestFor(page.items),
      this.postingStates(page.items.map((item) => item.id)),
    ]);
    return toPaginatedResult(
      page.items.map((item) => ({
        ...toInvoiceListItem(item, branches),
        suggestedAccounting: suggestions.get(item.id) ?? null,
        postingStatus: posting(item.id),
      })),
      page.page,
      page.pageSize,
      page.total,
      page.summaries,
    );
  }

  findColumnOptions(
    column: string,
    search: string | undefined,
    page: number,
    pageSize: number,
    filters?: string,
  ) {
    return this.query.findColumnOptions(
      column,
      search,
      page,
      pageSize,
      filters,
    );
  }

  getStats() {
    return this.query.getStats();
  }

  async findOne(id: string) {
    const entity = await this.requireById(id);
    const [items, branches, suggestions, posting] = await Promise.all([
      this.query.findItems(id),
      this.query.findBranches([entity]),
      this.suggestion.suggestFor([entity]),
      this.postingStates([id]),
    ]);
    return {
      message: INVOICE_MESSAGES.FETCHED,
      data: {
        ...toInvoiceResponse(entity, items, branches),
        suggestedAccounting: suggestions.get(entity.id) ?? null,
        postingStatus: posting(entity.id),
      },
    };
  }

  async create(dto: CreateInvoiceDto, userId?: string) {
    await this.assertBranchesExist(resolveBranchIds(dto));
    const entity = await this.command.create(dto, userId ?? null);
    const branches = await this.query.findBranches([entity]);
    return {
      message: INVOICE_MESSAGES.CREATED,
      data: toInvoiceResponse(entity, undefined, branches),
    };
  }

  async update(id: string, dto: UpdateInvoiceDto) {
    const entity = await this.requireById(id);
    await this.assertBranchesExist(resolveBranchIds(dto));
    const saved = await this.command.update(entity, dto);
    const [branches, posting] = await Promise.all([
      this.query.findBranches([saved]),
      this.postingStates([id]),
    ]);
    return {
      message: INVOICE_MESSAGES.UPDATED,
      data: {
        ...toInvoiceResponse(saved, undefined, branches),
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

  async bulkSetNotes(ids: string[], notes: string | null) {
    const result = await this.command.bulkSetNotes(ids, notes);
    return { message: INVOICE_MESSAGES.BULK_UPDATED, data: result };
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

export { FinanceInvoicesService as InvoicesService };

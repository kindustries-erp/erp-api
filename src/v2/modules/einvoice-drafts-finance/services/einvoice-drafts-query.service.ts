import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { toPagedList } from '@/common/utils/paginated-result';
import { applyMultiKeywordMultiFieldFilter } from '@/common/utils/query-builder.util';
import {
  EinvoiceDraftStatus,
  toEinvoiceDraftResponse,
} from '@/v2/core/engines/sinvoice';
import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';
import type {
  EinvoiceDraftListItem,
  QueryEinvoiceDraftsDto,
} from '../dto/einvoice-draft-list.dto';
import { EinvoiceDraftFinance } from '../entities/einvoice-draft-finance.entity';
import {
  financeInvoiceKey,
  issuedInvoiceRef,
} from '../helpers/issued-invoice.helper';
import { manualInputOf } from '../sources/manual-einvoice.source';

const SEARCH_COLUMNS = [
  'd.document_code',
  'd.buyer_name',
  'd.buyer_tax_code',
  'd.transaction_uuid',
  'd.invoice_no',
];

/** Danh sách nháp của mọi loại chứng từ, mới nhất trước. */
@Injectable()
export class EinvoiceDraftsQueryService {
  constructor(
    @InjectRepository(EinvoiceDraftFinance)
    private readonly drafts: Repository<EinvoiceDraftFinance>,
    @InjectRepository(FinanceInvoice)
    private readonly invoices: Repository<FinanceInvoice>,
  ) {}

  async findAll(branchId: string | undefined, query: QueryEinvoiceDraftsDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const qb = this.drafts
      .createQueryBuilder('d')
      .where('d.is_deleted = false');
    if (branchId) qb.andWhere('d.branch_id = :branchId', { branchId });
    if (query.status)
      qb.andWhere('d.status = :status', { status: query.status });
    if (query.documentType)
      qb.andWhere('d.document_type = :documentType', {
        documentType: query.documentType,
      });
    const keyword = query.search?.trim();
    if (keyword)
      applyMultiKeywordMultiFieldFilter(
        qb,
        SEARCH_COLUMNS,
        keyword,
        'draft_search',
      );
    const [rows, total] = await qb
      .orderBy('d.createdAt', 'DESC')
      .addOrderBy('d.id', 'DESC')
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();
    const issued = await this.findIssuedInvoices(rows);
    return toPagedList(
      rows.map((d) => this.toItem(d, issued)),
      page,
      pageSize,
      total,
    );
  }

  private toItem(
    d: EinvoiceDraftFinance,
    issued: ReadonlyMap<string, string>,
  ): EinvoiceDraftListItem {
    const ref = issuedInvoiceRef(d);
    return {
      ...toEinvoiceDraftResponse(d),
      // Danh sách chung không dựng lại chứng từ nên không biết đã lệch hay chưa.
      hasChanges: null,
      documentType: d.documentType,
      documentId: d.documentId,
      documentCode: d.documentCode,
      branchId: d.branchId,
      manual: manualInputOf(d),
      financeInvoiceId: ref
        ? (issued.get(financeInvoiceKey(ref)) ?? null)
        : null,
    };
  }

  /** Hóa đơn bán ra đã đồng bộ về, khớp theo MST người bán, ký hiệu và số. */
  private async findIssuedInvoices(
    rows: ReadonlyArray<EinvoiceDraftFinance>,
  ): Promise<Map<string, string>> {
    const refs = rows
      .filter((d) => d.status === EinvoiceDraftStatus.ISSUED)
      .map(issuedInvoiceRef)
      .filter((r) => r !== null);
    if (!refs.length) return new Map();
    const found = await this.invoices.find({
      select: {
        id: true,
        sellerTaxCode: true,
        serialNo: true,
        invoiceNoNormalized: true,
      },
      where: {
        direction: 'OUT' as FinanceInvoice['direction'],
        isDeleted: false,
        sellerTaxCode: In([...new Set(refs.map((r) => r.sellerTaxCode))]),
        invoiceNoNormalized: In([...new Set(refs.map((r) => r.invoiceNo))]),
      },
    });
    return new Map(
      found.map((i) => [
        financeInvoiceKey({
          sellerTaxCode: i.sellerTaxCode ?? '',
          serialNo: i.serialNo ?? '',
          invoiceNo: i.invoiceNoNormalized ?? '',
        }),
        i.id,
      ]),
    );
  }
}

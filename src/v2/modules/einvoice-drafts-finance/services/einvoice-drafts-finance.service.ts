import { Injectable } from '@nestjs/common';
import { DataSource, In, type EntityManager } from 'typeorm';
import {
  AbstractEinvoiceDraftService,
  EINVOICE_EXPORTED_STATUSES,
  einvoiceOpenUrl,
  type EinvoiceDraftSource,
  type EinvoiceExportedRef,
  type SinvoiceCredentials,
} from '@/v2/core/engines/sinvoice';
import { EinvoiceDraftFinance } from '../entities/einvoice-draft-finance.entity';
import { readSinvoiceCredentials } from '../helpers/sinvoice-credentials.reader';

type AnySource = EinvoiceDraftSource<unknown>;

/** Quy trình hóa đơn nháp trên bảng chung; module chứng từ gọi kèm `EinvoiceDraftSource` của mình. */
@Injectable()
export class EinvoiceDraftsFinanceService extends AbstractEinvoiceDraftService<EinvoiceDraftFinance> {
  private readonly sources = new Map<string, AnySource>();

  constructor(dataSource: DataSource) {
    super(dataSource, EinvoiceDraftFinance);
  }

  /** Module chứng từ đăng ký lúc khởi động để màn hình nháp chung gọi lại được. */
  registerSource<D, R extends string>(source: EinvoiceDraftSource<D, R>): void {
    this.sources.set(source.documentType, source as unknown as AnySource);
  }

  sourceOf(documentType: string): AnySource | undefined {
    return this.sources.get(documentType);
  }

  /** Hóa đơn đã xuất theo id chứng từ, một truy vấn cho cả trang danh sách. */
  async exportedByDocuments<R extends string>(
    documentType: string,
    documentIds: string[],
  ): Promise<Map<string, EinvoiceExportedRef<R>[]>> {
    const map = new Map<string, EinvoiceExportedRef<R>[]>();
    if (!documentIds.length) return map;
    const rows = await this.dataSource.manager.find(EinvoiceDraftFinance, {
      // Bỏ payload gửi/nhận (nặng), danh sách không dùng.
      select: [
        'id',
        'documentId',
        'buyerRole',
        'buyerTaxCode',
        'status',
        'invoiceNo',
        'supplierTaxCode',
        'createdAt',
        'extraData',
      ],
      where: {
        documentType,
        documentId: In(documentIds),
        isDeleted: false,
        status: In([...EINVOICE_EXPORTED_STATUSES]),
      },
      order: { buyerRole: 'ASC' },
    });
    for (const d of rows) {
      const ref: EinvoiceExportedRef<R> = {
        buyerRole: d.buyerRole as R,
        status: d.status as EinvoiceExportedRef['status'],
        invoiceNo: d.invoiceNo,
        url: einvoiceOpenUrl(d),
      };
      map.set(d.documentId, [...(map.get(d.documentId) ?? []), ref]);
    }
    return map;
  }

  protected readCredentials(m: EntityManager): Promise<SinvoiceCredentials> {
    return readSinvoiceCredentials(m);
  }
}

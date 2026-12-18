import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  EinvoiceOriginalPdfBatchService,
  EinvoiceOriginalPdfService,
  type OriginalPdfLookupInfo,
} from '@/v2/modules/einvoice-sync-finance';

import { ErpEInvoiceSync } from '../../entities/erp_einvoice_sync.entity';

export interface SyncAdvancedParams {
  companyTaxCode: string;
  syncType: 'purchase' | 'sold';
  /** Không còn tác dụng (giữ cho client cũ); server chọn hóa đơn theo chiều và kỳ. */
  queryType?: 'query' | 'sco-query' | 'all';
  fromDate: string;
  toDate: string;
  /** Thử lại cả hóa đơn đã lỗi. Route V1 mặc định `true` như hành vi cũ. */
  includeFailed?: boolean;
  /** `runId` do web sinh để mở terminal SSE trước khi gọi. */
  runId?: string;
}

export interface DownloadInvoiceResult {
  invoiceId: string;
  invoiceNo: string;
  success: boolean;
  pdfSource: string | null;
  pdfFileKey: string | null;
  pdfError: string | null;
}

export interface ManualPdfUploadResult {
  invoiceId: string;
  pdfFileKey: string;
  pdfSource: string;
}

export type InvoiceLookupInfoResult = OriginalPdfLookupInfo;

/**
 * Route V1 `erp-invoices/original-pdf/*` ủy quyền sang V2 (`einvoice-sync-finance`):
 * V2 ghi `finance_invoices` rồi mirror về `erp_invoices`. V1 chỉ còn giữ phiên `erp_einvoice_sync`
 * để client cũ poll `sync-status`; tiến độ chi tiết từng hóa đơn đi qua SSE theo `runId`.
 */
@Injectable()
export class InvoiceOriginalPdfFacade {
  private readonly logger = new Logger(InvoiceOriginalPdfFacade.name);

  constructor(
    @InjectRepository(ErpEInvoiceSync)
    private readonly syncRepo: Repository<ErpEInvoiceSync>,
    private readonly pdf: EinvoiceOriginalPdfService,
    private readonly batch: EinvoiceOriginalPdfBatchService,
  ) {}

  async downloadForInvoice(invoiceId: string): Promise<DownloadInvoiceResult> {
    const r = await this.pdf.downloadOne(invoiceId);
    return {
      invoiceId: r.invoiceId,
      invoiceNo: r.invoiceNo,
      success: r.success,
      pdfSource: r.pdfSource,
      pdfFileKey: r.pdfFileKey,
      pdfError: r.pdfError,
    };
  }

  async startAdvancedSync(
    params: SyncAdvancedParams,
    userId?: string,
  ): Promise<{
    syncId: string;
    totalFound: number;
    status: string;
    runId: string;
  }> {
    const sync = await this.syncRepo.save(
      this.syncRepo.create({
        companyTaxCode: params.companyTaxCode,
        syncType: params.syncType,
        queryType: params.queryType || 'all',
        fromDate: new Date(params.fromDate),
        toDate: new Date(params.toDate),
        createdBy: userId || null,
        status: 'in_progress',
        totalFound: 0,
        totalPdfSuccess: 0,
        totalPdfFailed: 0,
      }),
    );

    let started: Awaited<ReturnType<EinvoiceOriginalPdfBatchService['start']>>;
    try {
      started = await this.batch.start({
        direction: params.syncType === 'sold' ? 'OUT' : 'IN',
        dateFrom: params.fromDate.slice(0, 10),
        dateTo: params.toDate.slice(0, 10),
        includeFailed: params.includeFailed ?? true,
        runId: params.runId,
        onProgress: (c) =>
          this.syncRepo.update(sync.id, {
            totalPdfSuccess: c.success + c.skipped,
            totalPdfFailed: c.failed,
          }),
      });
    } catch (err) {
      await this.syncRepo.update(sync.id, {
        status: 'failed',
        errorMessage: (err as Error).message,
      });
      throw err;
    }

    await this.syncRepo.update(sync.id, { totalFound: started.total });
    started.completion
      .then((c) =>
        this.syncRepo.update(sync.id, {
          status: 'completed',
          totalPdfSuccess: c.success + c.skipped,
          totalPdfFailed: c.failed,
        }),
      )
      .catch((err: Error) => {
        this.logger.error(`Phiên tải PDF gốc ${sync.id} lỗi: ${err.message}`);
        return this.syncRepo.update(sync.id, {
          status: 'failed',
          errorMessage: err.message,
        });
      })
      .catch(() => undefined);

    return {
      syncId: sync.id,
      totalFound: started.total,
      status: started.total > 0 ? 'in_progress' : 'completed',
      runId: started.runId,
    };
  }

  getLookupInfo(invoiceId: string): Promise<InvoiceLookupInfoResult> {
    return this.pdf.getLookupInfo(invoiceId);
  }

  /** Nhận PDF do người dùng tự tải từ cổng NCC. Key do server sinh, không nhận đường dẫn từ client. */
  uploadManualPdf(
    invoiceId: string,
    fileBuffer: Buffer,
  ): Promise<ManualPdfUploadResult> {
    return this.pdf.uploadManual(invoiceId, fileBuffer);
  }

  async getSyncStatus(syncId: string): Promise<ErpEInvoiceSync> {
    const sync = await this.syncRepo.findOne({ where: { id: syncId } });
    if (!sync)
      throw new NotFoundException(`Sync session with ID ${syncId} not found`);
    return sync;
  }
}

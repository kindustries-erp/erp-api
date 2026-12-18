import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import { R2Service } from '@/r2/r2.service';
import {
  classifyPdfFailure,
  InvoiceProviderDetectorService,
  type PdfFailKind,
} from '@/v2/core/engines/einvoice-gdt/original-pdf';
import { LegacyFileRegistrarService } from '@/v2/modules/file-attachments-management/services/legacy-file-registrar.service';
import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';
import { LegacyInvoiceMirror } from '@/v2/modules/invoices-finance/legacy-mirror/legacy-invoice-mirror';

import { OriginalPdfFetcher } from '../original-pdf/original-pdf-fetcher';
import {
  isPdfBuffer,
  isStaleLookupUrl,
  originalPdfKey,
} from '../original-pdf/original-pdf.helper';

export const MAX_MANUAL_PDF_BYTES = 10 * 1024 * 1024;

export interface OriginalPdfOutcome {
  invoiceId: string;
  invoiceNo: string;
  success: boolean;
  /** true khi bỏ qua vì đã có PDF tải tay (không ép tải lại). */
  skipped?: boolean;
  via?: string;
  pdfSource: string | null;
  pdfFileKey: string | null;
  pdfError: string | null;
  pdfFailKind: PdfFailKind | null;
}

export interface OriginalPdfLookupInfo {
  invoiceId: string;
  invoiceNo: string;
  providerCode: string;
  providerName: string;
  msttcgp: string | null;
  lookupCode: string | null;
  lookupUrl: string | null;
  pdfSource: string | null;
  pdfFileKey: string | null;
  pdfError: string | null;
  pdfFailKind: PdfFailKind | null;
  pdfAttempts: number;
  pdfAttemptedAt: string | null;
  hasXml: boolean;
  hints: { label: string; value: string }[];
}

type PdfColumns = Pick<
  FinanceInvoice,
  | 'pdfFileKey'
  | 'pdfSource'
  | 'pdfError'
  | 'pdfFailKind'
  | 'pdfAttempts'
  | 'pdfAttemptedAt'
  | 'providerCode'
  | 'lookupCode'
  | 'lookupUrl'
>;

/**
 * PDF gốc của một hóa đơn trên V2: tải từ NCC/S-Invoice, tải lên tay, xem thông tin tra cứu.
 * Ghi `finance_invoices` rồi mirror về bảng hóa đơn V1 trong cùng transaction.
 * File R2 dùng key cố định `invoices/pdf/<id>.pdf`.
 */
@Injectable()
export class EinvoiceOriginalPdfService {
  private readonly logger = new Logger(EinvoiceOriginalPdfService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly fetcher: OriginalPdfFetcher,
    private readonly detector: InvoiceProviderDetectorService,
    private readonly r2: R2Service,
    private readonly mirror: LegacyInvoiceMirror,
    private readonly registrar: LegacyFileRegistrarService,
  ) {}

  async findInvoice(id: string): Promise<FinanceInvoice> {
    const invoice = await this.dataSource
      .getRepository(FinanceInvoice)
      .findOne({ where: { id, isDeleted: false } });
    if (!invoice) throw new NotFoundException(`Không tìm thấy hóa đơn ${id}`);
    return invoice;
  }

  /**
   * Tải PDF gốc cho một hóa đơn. Không ghi đè PDF tải tay trừ khi `force`. Không ném lỗi tải: trả về `success=false`.
   * `countAttempt`: lượt theo lô (tay, hook, tải bù) tăng `pdf_attempts`; bấm tải lại một hóa đơn thì không.
   */
  async downloadOne(
    idOrInvoice: string | FinanceInvoice,
    opts: { force?: boolean; countAttempt?: boolean } = {},
  ): Promise<OriginalPdfOutcome> {
    const invoice =
      typeof idOrInvoice === 'string'
        ? await this.findInvoice(idOrInvoice)
        : idOrInvoice;
    if (invoice.pdfSource === 'manual_upload' && !opts.force) {
      return this.outcome(invoice, true, { skipped: true });
    }

    const attempt = {
      pdfAttempts: (invoice.pdfAttempts ?? 0) + (opts.countAttempt ? 1 : 0),
      pdfAttemptedAt: new Date(),
    };
    let via: string | undefined;
    try {
      const fetched = await this.fetcher.fetch(invoice);
      via = fetched.via;
      const lookup = {
        providerCode: fetched.lookup.providerCode,
        lookupCode: fetched.lookup.lookupCode,
        lookupUrl: fetched.lookup.lookupUrl,
      };
      if (!isPdfBuffer(fetched.pdf)) {
        const error = fetched.pdf
          ? `${fetched.via} trả về tệp không phải PDF`
          : fetched.error || 'Tải PDF gốc thất bại';
        await this.persist(invoice, {
          ...lookup,
          ...attempt,
          pdfSource: 'failed',
          pdfError: error,
          pdfFailKind: fetched.pdf
            ? 'manual'
            : (fetched.failKind ?? classifyPdfFailure({ error })),
        });
        return this.outcome(invoice, false, { via });
      }
      await this.storePdf(invoice, fetched.pdf, {
        ...lookup,
        ...attempt,
        pdfSource: 'provider_original',
      });
      return this.outcome(invoice, true, { via });
    } catch (err) {
      const message = (err as Error).message;
      this.logger.error(`Lỗi tải PDF gốc hóa đơn ${invoice.id}: ${message}`);
      try {
        await this.persist(invoice, {
          ...attempt,
          pdfSource: 'failed',
          pdfError: message,
          pdfFailKind: classifyPdfFailure({ error: message }),
        });
      } catch (persistErr) {
        this.logger.error(
          `Không ghi được lỗi PDF của ${invoice.id}: ${(persistErr as Error).message}`,
        );
      }
      return this.outcome(invoice, false, { via, error: message });
    }
  }

  /** Nhận PDF người dùng tự tải từ cổng NCC. Key do server sinh. */
  async uploadManual(invoiceId: string, file: Buffer) {
    const invoice = await this.findInvoice(invoiceId);
    if (file.length > MAX_MANUAL_PDF_BYTES)
      throw new BadRequestException('File PDF vượt quá 10MB');
    if (!isPdfBuffer(file))
      throw new BadRequestException('Tệp tải lên không phải PDF hợp lệ');
    await this.storePdf(invoice, file, { pdfSource: 'manual_upload' });
    return {
      invoiceId: invoice.id,
      pdfFileKey: invoice.pdfFileKey as string,
      pdfSource: 'manual_upload',
    };
  }

  async getLookupInfo(invoiceId: string): Promise<OriginalPdfLookupInfo> {
    const invoice = await this.findInvoice(invoiceId);
    const detected = this.detector.detectFromMetadata(
      null,
      invoice.sellerTaxCode,
      invoice.lookupCode,
      invoice.lookupUrl,
    );
    const xml = await this.fetcher.readXml(invoice);
    const fromXml = xml
      ? this.detector.detectFromXml(xml, invoice.sellerTaxCode)
      : null;
    const provider =
      fromXml && fromXml.providerCode !== 'OTHER' ? fromXml : detected;
    return {
      invoiceId: invoice.id,
      invoiceNo: invoice.invoiceNo,
      providerCode: provider.providerCode,
      providerName: provider.providerName,
      msttcgp: provider.msttcgp || null,
      lookupCode: invoice.lookupCode || fromXml?.lookupCode || null,
      lookupUrl:
        (isStaleLookupUrl(invoice.lookupUrl) ? null : invoice.lookupUrl) ||
        provider.lookupUrl ||
        null,
      pdfSource: invoice.pdfSource || null,
      pdfFileKey: invoice.pdfFileKey || null,
      pdfError: invoice.pdfError || null,
      pdfFailKind: invoice.pdfFailKind ?? null,
      pdfAttempts: invoice.pdfAttempts ?? 0,
      pdfAttemptedAt: invoice.pdfAttemptedAt
        ? new Date(invoice.pdfAttemptedAt).toISOString()
        : null,
      hasXml: !!invoice.xmlFileKey,
      hints: fromXml?.hints ?? [],
    };
  }

  /** Upload R2 rồi ghi DB. Ghi DB lỗi mà trước đó chưa có PDF thì xóa file vừa upload. */
  private async storePdf(
    invoice: FinanceInvoice,
    pdf: Buffer,
    columns: Partial<PdfColumns>,
  ): Promise<void> {
    const key = originalPdfKey(invoice.id);
    const hadPdf = !!invoice.pdfFileKey;
    await this.r2.uploadBuffer(key, pdf, 'application/pdf');
    try {
      await this.persist(invoice, {
        ...columns,
        pdfFileKey: key,
        pdfError: null,
        pdfFailKind: null,
      });
    } catch (err) {
      if (!hadPdf) {
        await this.r2
          .deleteObject(key)
          .catch((e: Error) =>
            this.logger.warn(`Không xóa được ${key}: ${e.message}`),
          );
      }
      throw err;
    }
    await this.registrar
      .registerInvoiceFile({
        invoiceId: invoice.id,
        fileKey: key,
        column: 'pdf_file_key',
        fileName: `${invoice.invoiceNo ?? invoice.id}.pdf`,
        fileSize: pdf.length,
      })
      .catch((e: Error) =>
        this.logger.warn(`Không đăng ký được file ${key}: ${e.message}`),
      );
  }

  /** Ghi các cột PDF/tra cứu (bỏ giá trị null của lookup để không xóa dữ liệu cũ) và mirror cùng transaction. */
  private async persist(
    invoice: FinanceInvoice,
    columns: Partial<PdfColumns>,
  ): Promise<void> {
    const patch: Partial<PdfColumns> = {};
    for (const [k, v] of Object.entries(columns) as [
      keyof PdfColumns,
      string | null | undefined,
    ][]) {
      if (v === undefined) continue;
      const isLookup =
        k === 'providerCode' || k === 'lookupCode' || k === 'lookupUrl';
      if (isLookup && !v) continue;
      (patch as Record<string, unknown>)[k] = v;
    }
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(FinanceInvoice).update(invoice.id, patch);
      await this.mirror.mirror(manager, [invoice.id]);
    });
    Object.assign(invoice, patch);
  }

  private outcome(
    invoice: FinanceInvoice,
    success: boolean,
    extra: { skipped?: boolean; via?: string; error?: string } = {},
  ): OriginalPdfOutcome {
    return {
      invoiceId: invoice.id,
      invoiceNo: invoice.invoiceNo,
      success,
      ...(extra.skipped ? { skipped: true } : {}),
      ...(extra.via ? { via: extra.via } : {}),
      pdfSource: invoice.pdfSource ?? null,
      pdfFileKey: invoice.pdfFileKey ?? null,
      pdfError: extra.error ?? invoice.pdfError ?? null,
      pdfFailKind: success ? null : (invoice.pdfFailKind ?? null),
    };
  }
}

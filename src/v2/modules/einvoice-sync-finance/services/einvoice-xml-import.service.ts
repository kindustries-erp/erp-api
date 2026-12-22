import { Injectable, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'crypto';

import { R2Service } from '@/r2/r2.service';
import {
  buildInvoiceR2Key,
  formatInvoiceProgressRef,
  GdtDirection,
  parseVietnamInvoiceXml,
  XmlParseError,
} from '@/v2/core/engines/einvoice-gdt';
import { LegacyFileRegistrarService } from '@/v2/modules/file-attachments-management/services/legacy-file-registrar.service';

import {
  buildImportPdfKey,
  cleanBaseName,
  extractImportEntries,
  XmlImportEntry,
  XmlImportErrorItem,
  XmlImportFile,
} from '../helpers/xml-import-files.helper';
import { mapXmlInvoice } from '../helpers/xml-payload.mapper';
import { InvoiceSyncHookRegistry } from '../invoice-sync-hook.registry';
import { EinvoiceInvoiceStore } from './einvoice-invoice-store.service';
import { EinvoiceSyncProgress } from './einvoice-sync-progress.service';
import {
  EinvoiceSyncRunReporter,
  RunStepReporter,
} from './einvoice-sync-run-reporter';
import { EinvoiceXmlInvoiceStore } from './einvoice-xml-invoice-store.service';
import { attachOrphanPdfs, XmlImportPdfAttached } from './xml-import-orphans';

export interface XmlImportSkippedItem {
  filename: string;
  invoiceNo: string;
  sellerName: string | null;
  sellerTaxCode: string | null;
  reason: 'DUPLICATE';
}

/** PDF ghép cặp với XML nhưng không gắn vì hóa đơn đã có PDF. */
export interface XmlImportPdfSkipped {
  filename: string;
  invoiceNo: string;
  invoiceId: string;
  reason: 'HAS_PDF';
}

/** Cùng dạng `BulkImportResult` của V1, thêm `runId` để web lọc SSE. */
export interface XmlImportResult {
  importId: string;
  runId: string;
  direction: GdtDirection;
  total: number;
  created: number;
  skipped: XmlImportSkippedItem[];
  errors: XmlImportErrorItem[];
  pdfAttached: XmlImportPdfAttached[];
  pdfOrphans: XmlImportErrorItem[];
  /** Trường mới, tùy chọn với V1: PDF kèm XML bị bỏ qua vì hóa đơn đã có PDF. */
  pdfSkipped: XmlImportPdfSkipped[];
}

export interface XmlImportOptions {
  /** Id lượt do client tạo trước khi gửi file, để nghe SSE ngay từ dòng đầu. */
  runId?: string;
  userId?: string | null;
}

const XML_MIME = 'application/xml';
const PDF_MIME = 'application/pdf';

/**
 * Nhập hóa đơn từ file XML/PDF/ZIP vào V2 (`finance_*`, mirror về V1).
 * Mỗi hóa đơn một transaction; lỗi của một file không dừng cả lượt.
 * Hóa đơn mới tạo chạy hook `xml` (sổ phụ tùng VinFast, phân loại AI) sau khi xong lượt.
 */
@Injectable()
export class EinvoiceXmlImportService {
  private readonly logger = new Logger(EinvoiceXmlImportService.name);

  constructor(
    private readonly xmlStore: EinvoiceXmlInvoiceStore,
    private readonly store: EinvoiceInvoiceStore,
    private readonly r2: R2Service,
    private readonly progress: EinvoiceSyncProgress,
    private readonly hooks: InvoiceSyncHookRegistry,
    @Optional() private readonly fileRegistrar?: LegacyFileRegistrarService,
  ) {}

  async importFiles(
    files: XmlImportFile[],
    direction: GdtDirection,
    options: XmlImportOptions = {},
  ): Promise<XmlImportResult> {
    const run = new EinvoiceSyncRunReporter(
      this.progress,
      'xml-import',
      direction,
      options.runId,
      { kind: 'xml-import', trigger: 'manual', startedBy: options.userId },
    );
    const result: XmlImportResult = {
      importId: randomUUID(),
      runId: run.runId,
      direction,
      total: files.length,
      created: 0,
      skipped: [],
      errors: [],
      pdfAttached: [],
      pdfOrphans: [],
      pdfSkipped: [],
    };
    const createdIds: string[] = [];
    let crashed: Error | null = null;
    try {
      await this.runImport(files, direction, options, run, result, createdIds);
    } catch (err) {
      crashed = err as Error;
      throw err;
    } finally {
      await this.runHooks(direction, createdIds, run);
      this.finishRun(run, result, crashed);
    }
    return result;
  }

  private async runImport(
    files: XmlImportFile[],
    direction: GdtDirection,
    options: XmlImportOptions,
    run: EinvoiceSyncRunReporter,
    result: XmlImportResult,
    createdIds: string[],
  ): Promise<void> {
    const { xmlEntries, pdfEntries } = extractImportEntries(
      files,
      result.errors,
    );
    for (const err of result.errors) {
      run.line({
        stage: 'import',
        level: 'error',
        message: `${err.filename}: ${err.reason}`,
      });
    }
    run.line({
      stage: 'import',
      message: `Nhận ${files.length} file: ${xmlEntries.length} XML, ${pdfEntries.length} PDF.`,
      current: 0,
      total: xmlEntries.length,
    });

    const pdfMap = new Map(
      pdfEntries.map((p) => [cleanBaseName(p.filename), p]),
    );
    for (const [index, file] of xmlEntries.entries()) {
      run.line({
        stage: 'import',
        message: `Đọc ${file.filename}`,
        current: index + 1,
      });
      try {
        await this.importOne(
          file,
          pdfMap,
          direction,
          run,
          result,
          createdIds,
          options.userId,
        );
      } catch (err) {
        const reason =
          err instanceof XmlParseError
            ? err.message
            : `Lỗi hệ thống: ${(err as Error).message}`;
        result.errors.push({ filename: file.filename, reason });
        run.line({
          stage: 'import',
          level: 'error',
          message: `${file.filename}: ${reason}`,
        });
      }
    }

    await attachOrphanPdfs({
      pdfs: [...pdfMap.values()],
      direction,
      xmlStore: this.xmlStore,
      upload: (key, entry) => this.r2.uploadBuffer(key, entry.buffer, PDF_MIME),
      removeUploaded: (key) => this.removeUploaded([key]),
      register: (invoiceId, key, entry, column) =>
        this.fileRegistrar?.registerInvoiceFile({
          invoiceId,
          fileKey: key,
          column,
          fileName: entry.filename,
          fileSize: entry.buffer.length,
          userId: options.userId,
        }),
      run,
      result,
    });
  }

  /** Hook `xml` cho hóa đơn mới tạo; lỗi hook chỉ ghi dòng cảnh báo, không làm hỏng lượt. */
  private async runHooks(
    direction: GdtDirection,
    createdIds: string[],
    run: EinvoiceSyncRunReporter,
  ): Promise<void> {
    if (createdIds.length === 0) return;
    run.line({
      stage: 'hooks',
      message: `Chạy xử lý sau nhập (sổ phụ tùng, phân loại) cho ${createdIds.length} hóa đơn mới...`,
    });
    try {
      await this.hooks.run({
        trigger: 'xml',
        direction,
        invoiceIds: createdIds,
        progress$: this.progress.progress$,
        runId: run.runId,
      });
    } catch (err) {
      this.logger.warn(`Hook xml lỗi: ${(err as Error).message}`);
      run.line({
        stage: 'hooks',
        level: 'warn',
        message: `Xử lý sau nhập lỗi: ${(err as Error).message}`,
      });
    }
  }

  private finishRun(
    run: EinvoiceSyncRunReporter,
    result: XmlImportResult,
    crashed: Error | null,
  ): void {
    if (crashed) {
      run.finish(`Nhập dừng giữa chừng: ${crashed.message}`, 'error');
      return;
    }
    const failed = result.errors.length + result.pdfOrphans.length;
    const skippedPdf = result.pdfSkipped.length
      ? `, ${result.pdfSkipped.length} PDF bỏ qua (HĐ đã có PDF)`
      : '';
    run.finish(
      `Nhập xong: ${result.created} mới, ${result.skipped.length} đã có, ${result.errors.length} lỗi, ${result.pdfAttached.length} PDF gắn, ${result.pdfOrphans.length} PDF chưa khớp${skippedPdf}.`,
      failed > 0 ? 'warn' : 'success',
    );
  }

  private async importOne(
    file: XmlImportEntry,
    pdfMap: Map<string, XmlImportEntry>,
    direction: GdtDirection,
    run: EinvoiceSyncRunReporter,
    result: XmlImportResult,
    createdIds: string[],
    userId?: string | null,
  ): Promise<void> {
    const parsed = parseVietnamInvoiceXml(file.buffer.toString('utf-8'));
    const payload = mapXmlInvoice(parsed, direction);
    const partnerName =
      direction === 'IN' ? parsed.sellerName : parsed.buyerName;
    const ref = formatInvoiceProgressRef({
      invoiceNo: parsed.invoiceNo,
      serialNo: parsed.serialNo,
      partnerName,
    });
    let report: RunStepReporter = run.forItem(ref);

    const existing = await this.xmlStore.findForXml(payload.key);
    const baseName = cleanBaseName(file.filename);
    const matchedPdf = pdfMap.get(baseName);
    if (matchedPdf) pdfMap.delete(baseName);

    const xmlFileKey = existing?.xmlFileKey
      ? null
      : await this.upload(
          buildInvoiceR2Key({
            direction,
            invoiceDate: parsed.invoiceDate,
            taxCode:
              direction === 'IN' ? parsed.sellerTaxCode : parsed.buyerTaxCode,
            serialNo: parsed.serialNo,
            invoiceNo: parsed.invoiceNo,
            ext: 'xml',
          }),
          file,
          XML_MIME,
          report,
        );
    const pdfFileKey =
      matchedPdf && !existing?.pdfFileKey
        ? await this.upload(
            buildImportPdfKey({
              direction,
              invoiceNo: parsed.invoiceNo,
              filename: matchedPdf.filename,
              tag: '0',
            }),
            matchedPdf,
            PDF_MIME,
            report,
          )
        : null;

    let saved: Awaited<ReturnType<EinvoiceXmlInvoiceStore['upsertFromXml']>>;
    try {
      saved = await this.xmlStore.upsertFromXml(payload, {
        xmlFileKey,
        pdfFileKey,
      });
    } catch (err) {
      // Transaction rollback: xóa file vừa upload để R2 không còn file mồ côi.
      await this.removeUploaded([xmlFileKey, pdfFileKey]);
      throw err;
    }
    report = run.forItem(ref, saved.id);
    const register = (
      key: string | null,
      entry: XmlImportEntry | undefined,
      column: 'xml_file_key' | 'pdf_file_key',
    ) =>
      key && entry
        ? this.fileRegistrar?.registerInvoiceFile({
            invoiceId: saved.id,
            fileKey: key,
            column,
            fileName: entry.filename,
            fileSize: entry.buffer.length,
            userId,
          })
        : undefined;
    await register(xmlFileKey, file, 'xml_file_key');
    await register(pdfFileKey, matchedPdf, 'pdf_file_key');
    if (matchedPdf && !pdfFileKey && existing?.pdfFileKey) {
      result.pdfSkipped.push({
        filename: matchedPdf.filename,
        invoiceNo: saved.invoice.invoiceNo,
        invoiceId: saved.id,
        reason: 'HAS_PDF',
      });
      report({
        stage: 'import',
        level: 'warn',
        message: `PDF ${matchedPdf.filename}: bỏ qua vì hóa đơn đã có PDF.`,
      });
    }
    if (pdfFileKey && matchedPdf) {
      result.pdfAttached.push({
        filename: matchedPdf.filename,
        invoiceNo: saved.invoice.invoiceNo,
        invoiceId: saved.id,
        serialNo: saved.invoice.serialNo ?? null,
        sellerName: saved.invoice.sellerName ?? null,
        totalAmount: saved.invoice.totalAmount ?? null,
      });
    }

    if (!saved.created) {
      result.skipped.push({
        filename: file.filename,
        invoiceNo: parsed.invoiceNo,
        sellerName: parsed.sellerName,
        sellerTaxCode: parsed.sellerTaxCode,
        reason: 'DUPLICATE',
      });
      report({
        stage: 'store',
        message: saved.changed
          ? 'Đã có trong hệ thống, bổ sung phần còn thiếu (XML/PDF/chi nhánh/dòng hàng).'
          : 'Đã có trong hệ thống, bỏ qua.',
      });
      if (saved.filledItems)
        report({
          stage: 'store',
          level: 'success',
          message: `Bù số từ XML cho ${saved.filledItems} dòng hàng.`,
        });
      if (saved.itemsMismatched)
        report({
          stage: 'store',
          level: 'warn',
          message: 'Dòng hàng đang lưu không khớp XML, giữ nguyên dòng hàng.',
        });
      return;
    }

    result.created += 1;
    createdIds.push(saved.id);
    report({
      stage: 'store',
      level: 'success',
      message: `Tạo mới: ${payload.items.length} dòng hàng${pdfFileKey ? ', có PDF' : ''}.`,
    });
    if (payload.relatedInvoiceNo)
      await this.linkOriginal(
        saved.id,
        payload,
        parsed.sellerTaxCode,
        direction,
        report,
      );
  }

  private async linkOriginal(
    invoiceId: string,
    payload: ReturnType<typeof mapXmlInvoice>,
    sellerTaxCode: string | null,
    direction: GdtDirection,
    report: RunStepReporter,
  ): Promise<void> {
    const no = payload.relatedInvoiceNo as string;
    try {
      const original = await this.store.linkOriginal(invoiceId, {
        shdgoc: no,
        khhdgoc: payload.relatedSerialNo,
        nbmst: direction === 'IN' ? sellerTaxCode : null,
      });
      report(
        original
          ? {
              stage: 'related',
              level: 'success',
              message: `Liên kết HĐ gốc số ${no}; gốc chuyển trạng thái ${original.taxInvoiceStatus}.`,
            }
          : {
              stage: 'related',
              level: 'warn',
              message: `HĐ gốc số ${no} chưa có trong hệ thống hoặc không phải HĐ thay thế/điều chỉnh.`,
            },
      );
    } catch (err) {
      this.logger.warn(`Liên kết HĐ gốc ${no} lỗi: ${(err as Error).message}`);
      report({
        stage: 'related',
        level: 'warn',
        message: `Liên kết HĐ gốc số ${no} lỗi: ${(err as Error).message}`,
      });
    }
  }

  /** Xóa file R2 đã upload; lỗi xóa chỉ ghi log. */
  private async removeUploaded(keys: Array<string | null>): Promise<void> {
    for (const key of keys) {
      if (!key) continue;
      try {
        await this.r2.deleteObject(key);
      } catch (err) {
        this.logger.warn(`Xóa file R2 ${key} lỗi: ${(err as Error).message}`);
      }
    }
  }

  private async upload(
    key: string,
    entry: XmlImportEntry,
    mime: string,
    report: RunStepReporter,
  ): Promise<string | null> {
    try {
      await this.r2.uploadBuffer(key, entry.buffer, mime);
      return key;
    } catch (err) {
      this.logger.warn(
        `R2 upload lỗi ${entry.filename}: ${(err as Error).message}`,
      );
      report({
        stage: 'import',
        level: 'warn',
        message: `Không lưu được ${entry.filename} lên kho file: ${(err as Error).message}`,
      });
      return null;
    }
  }
}

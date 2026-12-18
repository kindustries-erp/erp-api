import {
  buildImportPdfKey,
  XmlImportEntry,
  XmlImportErrorItem,
} from '../helpers/xml-import-files.helper';
import type { EinvoiceSyncRunReporter } from './einvoice-sync-run-reporter';
import type { EinvoiceXmlInvoiceStore } from './einvoice-xml-invoice-store.service';

export interface XmlImportPdfAttached {
  filename: string;
  invoiceNo: string;
  invoiceId: string;
  serialNo: string | null;
  sellerName: string | null;
  totalAmount: string | null;
}

export interface OrphanPdfContext {
  pdfs: XmlImportEntry[];
  direction: string;
  xmlStore: Pick<EinvoiceXmlInvoiceStore, 'findForOrphanPdf' | 'attachPdf'>;
  upload: (key: string, entry: XmlImportEntry) => Promise<unknown>;
  /** Xóa file vừa upload khi ghi DB lỗi (lỗi xóa chỉ ghi log ở phía gọi). */
  removeUploaded: (key: string) => Promise<unknown>;
  register: (
    invoiceId: string,
    key: string,
    entry: XmlImportEntry,
    column: 'pdf_file_key' | 'pdf_files',
  ) => Promise<unknown> | undefined;
  run: EinvoiceSyncRunReporter;
  result: {
    pdfAttached: XmlImportPdfAttached[];
    pdfOrphans: XmlImportErrorItem[];
  };
}

/**
 * PDF không có XML cùng tên: tìm hóa đơn theo số trong tên file rồi gắn.
 * Hóa đơn chưa có PDF thì điền `pdf_file_key`, đã có thì chỉ thêm đính kèm.
 * Mỗi PDF xử lý độc lập: lỗi của một file chỉ đưa file đó vào `pdfOrphans` kèm lý do.
 */
export async function attachOrphanPdfs(ctx: OrphanPdfContext): Promise<void> {
  for (const pdf of ctx.pdfs) {
    try {
      await attachOne(ctx, pdf);
    } catch (err) {
      const reason = `Lỗi hệ thống: ${(err as Error).message}`;
      ctx.result.pdfOrphans.push({ filename: pdf.filename, reason });
      ctx.run.line({
        stage: 'import',
        level: 'error',
        message: `PDF ${pdf.filename}: ${reason}`,
      });
    }
  }
}

async function attachOne(
  ctx: OrphanPdfContext,
  pdf: XmlImportEntry,
): Promise<void> {
  const { run, result } = ctx;
  const invoice = await ctx.xmlStore.findForOrphanPdf(
    pdf.filename,
    ctx.direction,
  );
  if (!invoice) {
    result.pdfOrphans.push({
      filename: pdf.filename,
      reason: 'Không tìm thấy hóa đơn khớp',
    });
    run.line({
      stage: 'import',
      level: 'warn',
      message: `PDF ${pdf.filename}: không tìm thấy hóa đơn khớp.`,
    });
    return;
  }

  const key = buildImportPdfKey({
    direction: ctx.direction,
    invoiceNo: invoice.invoiceNo,
    filename: pdf.filename,
    tag: 'orphan',
  });
  try {
    await ctx.upload(key, pdf);
  } catch {
    result.pdfOrphans.push({
      filename: pdf.filename,
      reason: 'R2 upload failed',
    });
    run.line({
      stage: 'import',
      level: 'error',
      message: `PDF ${pdf.filename}: không lưu được lên kho file.`,
    });
    return;
  }
  let filled: boolean;
  try {
    filled = await ctx.xmlStore.attachPdf(invoice.id, key);
  } catch (err) {
    await ctx.removeUploaded(key);
    throw err;
  }
  await ctx.register(
    invoice.id,
    key,
    pdf,
    filled ? 'pdf_file_key' : 'pdf_files',
  );
  result.pdfAttached.push({
    filename: pdf.filename,
    invoiceNo: invoice.invoiceNo,
    invoiceId: invoice.id,
    serialNo: invoice.serialNo ?? null,
    sellerName: invoice.sellerName ?? null,
    totalAmount: invoice.totalAmount ?? null,
  });
  run.line({
    stage: 'import',
    level: 'success',
    invoiceId: invoice.id,
    message: `PDF ${pdf.filename}: gắn vào HĐ ${invoice.invoiceNo}${invoice.serialNo ? ` · ${invoice.serialNo}` : ''}.`,
  });
}

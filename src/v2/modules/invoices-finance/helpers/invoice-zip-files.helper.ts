import AdmZip from 'adm-zip';

import type { InvoiceZipType } from '../dto/invoice-files-zip.dto';
import {
  invoiceZipFileName,
  invoiceZipFolder,
  uniqueZipPath,
  type InvoiceZipNameSource,
} from './invoice-zip-name.helper';

export interface InvoiceZipAttachment {
  key: string;
  name: string | null;
  mime: string | null;
  size: number | null;
}

export interface InvoiceZipSource extends InvoiceZipNameSource {
  pdfFileKey: string | null;
  xmlFileKey: string | null;
  pdfFiles: { key?: string }[] | null;
  attachments: InvoiceZipAttachment[];
}

export interface InvoiceZipTask {
  invoice: InvoiceZipSource;
  type: InvoiceZipType;
  key: string;
  size: number | null;
  /** Thứ tự khi một hóa đơn có nhiều file cùng loại. */
  index?: number;
}

/** Giới hạn khi mở gói ZIP của nhà cung cấp, cùng mức với nhập XML. */
export const PROVIDER_ZIP_LIMITS = {
  maxBytes: 50 * 1024 * 1024,
  maxEntries: 500,
};

const isType = (file: InvoiceZipAttachment, type: InvoiceZipType): boolean =>
  file.mime === `application/${type}` ||
  (type === 'xml' && file.mime === 'text/xml') ||
  (file.name ?? '').toLowerCase().endsWith(`.${type}`);

/** Khóa file của một loại, bỏ trùng. Dung lượng lấy từ tài liệu đính kèm nếu có. */
export function invoiceFileKeys(
  invoice: InvoiceZipSource,
  type: InvoiceZipType,
): string[] {
  const attached = invoice.attachments
    .filter((file) => isType(file, type))
    .map((file) => file.key);
  const keys =
    type === 'pdf'
      ? [
          ...attached,
          ...(invoice.pdfFiles ?? []).map((file) => file?.key),
          invoice.pdfFileKey,
        ]
      : [invoice.xmlFileKey ?? attached[0]];
  return [...new Set(keys.filter((key): key is string => !!key))];
}

/** Danh sách file cần tải và các hóa đơn không có file. */
export function planInvoiceZip(
  invoices: InvoiceZipSource[],
  types: InvoiceZipType[],
): { tasks: InvoiceZipTask[]; missing: string[] } {
  const tasks: InvoiceZipTask[] = [];
  const missing: string[] = [];
  for (const invoice of invoices) {
    for (const type of types) {
      const keys = invoiceFileKeys(invoice, type);
      if (!keys.length)
        missing.push(
          `${invoiceZipFileName(invoice, type)}: hóa đơn không có file ${type.toUpperCase()}`,
        );
      keys.forEach((key, i) =>
        tasks.push({
          invoice,
          type,
          key,
          size: invoice.attachments.find((f) => f.key === key)?.size ?? null,
          index: keys.length > 1 ? i + 1 : undefined,
        }),
      );
    }
  }
  return { tasks, missing };
}

const isZip = (buffer: Buffer): boolean =>
  buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;

/** File `.xml` trong gói ZIP của nhà cung cấp. Ném lỗi khi gói hỏng, vượt giới hạn hoặc không có XML. */
export function extractProviderXml(
  buffer: Buffer,
  limits = PROVIDER_ZIP_LIMITS,
): Buffer[] {
  const entries = new AdmZip(buffer)
    .getEntries()
    .filter((entry) => !entry.isDirectory);
  if (entries.length > limits.maxEntries)
    throw new Error('gói ZIP có quá nhiều file');
  const xml = entries.filter(
    ({ entryName }) =>
      /\.xml$/i.test(entryName) && !entryName.startsWith('__MACOSX/'),
  );
  if (!xml.length) throw new Error('gói ZIP không có file XML');
  // Kiểm cỡ khai báo trước khi giải nén, rồi kiểm lại cỡ thật.
  const declared = xml.reduce((sum, entry) => sum + entry.header.size, 0);
  if (declared > limits.maxBytes) throw new Error('gói ZIP quá lớn');
  let total = 0;
  return xml.map((entry) => {
    const data = entry.getData();
    total += data.length;
    if (total > limits.maxBytes) throw new Error('gói ZIP quá lớn');
    return data;
  });
}

/** Đổi nội dung tải về thành các file trong ZIP, tên không trùng nhau. */
export function toZipEntries(
  task: InvoiceZipTask,
  buffer: Buffer,
  used: Set<string>,
): { path: string; data: Buffer }[] {
  const files =
    task.type === 'xml' && isZip(buffer)
      ? extractProviderXml(buffer)
      : [buffer];
  const folder = invoiceZipFolder(task.invoice);
  return files.map((data, i) => ({
    data,
    path: uniqueZipPath(
      `${folder}/${invoiceZipFileName(
        task.invoice,
        task.type,
        files.length > 1 ? i + 1 : task.index,
      )}`,
      used,
    ),
  }));
}

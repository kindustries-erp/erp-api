import { once } from 'events';
import type { Transform, Writable } from 'stream';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

import { FileStorageGateway } from '@/v2/modules/file-attachments-management/services/file-storage.gateway';

import type {
  InvoiceFilesZipDto,
  InvoiceFilesZipPreviewDto,
} from '../dto/invoice-files-zip.dto';
import {
  planInvoiceZip,
  toZipEntries,
  type InvoiceZipSource,
  type InvoiceZipTask,
} from '../helpers/invoice-zip-files.helper';
import { invoiceZipFileName } from '../helpers/invoice-zip-name.helper';

export const INVOICE_ZIP_MAX_INVOICES = 500;
/** Số file tải trước từ kho; cũng là số file tối đa nằm trong RAM của một lượt. */
const PREFETCH = 5;
export const INVOICE_ZIP_REPORT_NAME = '_FILE_LOI.txt';

export interface InvoiceZipPlan {
  tasks: InvoiceZipTask[];
  missing: string[];
}

/** Phần của `archiver` 7 (CommonJS) đang dùng; gói kiểu đi kèm là bản 8 chỉ có ESM. */
interface ZipArchive extends Transform {
  append(data: Buffer | string, options: { name: string }): this;
  finalize(): Promise<void>;
  abort(): this;
}
type CreateArchive = (format: 'zip', options: object) => ZipArchive;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const createArchive = require('archiver') as CreateArchive;

type Loaded = { task: InvoiceZipTask; buffer?: Buffer };

/** Gói PDF/XML của nhiều hóa đơn thành ZIP, ghi thẳng ra luồng trả về. Chỉ đọc kho. */
@Injectable()
export class InvoiceFilesZipService {
  private readonly logger = new Logger(InvoiceFilesZipService.name);
  private readonly activeUsers = new Set<string>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: FileStorageGateway,
  ) {}

  async preview(
    dto: InvoiceFilesZipDto,
    scopeBranchId?: string,
  ): Promise<InvoiceFilesZipPreviewDto> {
    const invoiceCount = await this.countInvoices(dto, scopeBranchId);
    const overLimit = invoiceCount > INVOICE_ZIP_MAX_INVOICES;
    const tasks: InvoiceZipTask[] = overLimit
      ? []
      : planInvoiceZip(await this.loadInvoices(dto, scopeBranchId), dto.types)
          .tasks;
    return {
      invoiceCount,
      limit: INVOICE_ZIP_MAX_INVOICES,
      overLimit,
      invoicesWithFiles: new Set(tasks.map((task) => task.invoice.id)).size,
      fileCount: tasks.length,
      knownBytes: tasks.reduce((sum, task) => sum + (task.size ?? 0), 0),
      unknownSizeCount: tasks.filter((task) => task.size == null).length,
    };
  }

  /** Kiểm mọi điều kiện trước khi ghi byte đầu tiên, để lỗi còn trả về dạng JSON. */
  async prepare(
    dto: InvoiceFilesZipDto,
    scopeBranchId?: string,
  ): Promise<InvoiceZipPlan> {
    const count = await this.countInvoices(dto, scopeBranchId);
    if (count > INVOICE_ZIP_MAX_INVOICES)
      throw new BadRequestException(
        `Có ${count} hóa đơn, tối đa ${INVOICE_ZIP_MAX_INVOICES} hóa đơn mỗi lần tải. Vui lòng chọn kỳ ngắn hơn.`,
      );
    const plan = planInvoiceZip(
      await this.loadInvoices(dto, scopeBranchId),
      dto.types,
    );
    if (!plan.tasks.length)
      throw new BadRequestException(
        'Không có hóa đơn nào có file thuộc loại đã chọn.',
      );
    return plan;
  }

  /** Mỗi người một lượt; luôn nhả khóa khi xong, lỗi hoặc người dùng ngắt. */
  async runExclusive<T>(userId: string, work: () => Promise<T>): Promise<T> {
    if (this.activeUsers.has(userId))
      throw new ConflictException(
        'Bạn đang tải một file ZIP khác. Vui lòng đợi lượt đó xong.',
      );
    this.activeUsers.add(userId);
    try {
      return await work();
    } finally {
      this.activeUsers.delete(userId);
    }
  }

  /** Ghi ZIP ra `output`. Người dùng ngắt kết nối thì dừng đọc kho, không báo lỗi. */
  async write(plan: InvoiceZipPlan, output: Writable): Promise<void> {
    const archive = createArchive('zip', { store: true });
    const stop = new AbortController();
    const onClose = () => {
      if (!output.writableFinished) stop.abort();
    };
    output.once('close', onClose);
    archive.on('error', (error) => stop.abort(error));
    archive.pipe(output);

    const append = async (data: Buffer | string, name: string) => {
      const written = once(archive, 'entry', { signal: stop.signal });
      archive.append(data, { name });
      await written;
      // Kết nối chậm thì đợi người nhận đọc bớt, không dồn file vào RAM.
      if (output.writableNeedDrain)
        await once(output, 'drain', { signal: stop.signal });
    };

    const failed = [...plan.missing];
    const used = new Set<string>([INVOICE_ZIP_REPORT_NAME.toLowerCase()]);
    try {
      if (output.destroyed) stop.abort();
      for await (const { task, buffer } of this.load(plan.tasks, stop.signal)) {
        const label = invoiceZipFileName(task.invoice, task.type, task.index);
        if (!buffer) {
          failed.push(`${label}: không đọc được file từ kho lưu trữ`);
          continue;
        }
        let entries: ReturnType<typeof toZipEntries>;
        try {
          entries = toZipEntries(task, buffer, used);
        } catch (error) {
          failed.push(
            `${label}: ${error instanceof Error ? error.message : 'file hỏng'}`,
          );
          continue;
        }
        for (const entry of entries) await append(entry.data, entry.path);
      }
      if (failed.length) {
        const report = failed
          .map((line, i) => `${i + 1}. ${line}`)
          .join('\r\n');
        // BOM để Notepad trên Windows đọc đúng tiếng Việt.
        await append(
          `\uFEFFCác file không có trong gói ZIP:\r\n\r\n${report}\r\n`,
          INVOICE_ZIP_REPORT_NAME,
        );
      }
      // Bên nhận đã đóng thì `finalize` không bao giờ xong, nên phải dừng theo tín hiệu ngắt.
      const aborted = once(stop.signal, 'abort').then(() =>
        stop.signal.throwIfAborted(),
      );
      stop.signal.throwIfAborted();
      await Promise.race([archive.finalize(), aborted]);
    } catch (error) {
      archive.abort();
      if (!stop.signal.aborted || output.writable) {
        this.logger.error(
          'Tạo ZIP hóa đơn lỗi',
          error instanceof Error ? error.stack : String(error),
        );
      }
      // Cắt kết nối để trình duyệt biết file chưa trọn, không lưu file dở.
      output.destroy();
    } finally {
      output.off('close', onClose);
    }
  }

  /** Tải trước tối đa `PREFETCH` file, trả về đúng thứ tự. */
  private async *load(
    tasks: InvoiceZipTask[],
    signal: AbortSignal,
  ): AsyncGenerator<Loaded> {
    const queue: Promise<Loaded>[] = [];
    let next = 0;
    while (next < tasks.length || queue.length) {
      signal.throwIfAborted();
      while (next < tasks.length && queue.length < PREFETCH)
        queue.push(this.read(tasks[next++]));
      yield await queue.shift()!;
    }
  }

  private async read(task: InvoiceZipTask): Promise<Loaded> {
    try {
      return { task, buffer: await this.storage.downloadBuffer(task.key) };
    } catch {
      // Gateway đã ghi log kèm khóa file; báo cáo cho người dùng không lộ khóa.
      return { task };
    }
  }

  private where(
    dto: InvoiceFilesZipDto,
    scopeBranchId?: string,
  ): { sql: string; params: unknown[] } {
    const params: unknown[] = [];
    const conditions = ['e.is_deleted = false'];
    if (scopeBranchId) {
      params.push(scopeBranchId);
      conditions.push(`$${params.length}::uuid = ANY(e.branch_ids)`);
    }
    if (dto.ids) {
      params.push(dto.ids);
      conditions.push(`e.id = ANY($${params.length}::uuid[])`);
      return { sql: conditions.join(' AND '), params };
    }
    const add = (sql: string, value?: string) => {
      if (!value) return;
      params.push(value);
      conditions.push(`${sql} $${params.length}`);
    };
    add('e.direction =', dto.direction);
    add('e.invoice_date >=', dto.date_from);
    add('e.invoice_date <=', dto.date_to);
    return { sql: conditions.join(' AND '), params };
  }

  private async countInvoices(
    dto: InvoiceFilesZipDto,
    scopeBranchId?: string,
  ): Promise<number> {
    const { sql, params } = this.where(dto, scopeBranchId);
    const [row] = await this.dataSource.query<{ total: string }[]>(
      `SELECT COUNT(*) AS total FROM finance_invoices e WHERE ${sql}`,
      params,
    );
    return Number(row.total);
  }

  private loadInvoices(
    dto: InvoiceFilesZipDto,
    scopeBranchId?: string,
  ): Promise<InvoiceZipSource[]> {
    const { sql, params } = this.where(dto, scopeBranchId);
    return this.dataSource.query<InvoiceZipSource[]>(
      `SELECT e.id, TO_CHAR(e.invoice_date, 'YYYY-MM-DD') AS "date",
              e.serial_no AS "serialNo", e.invoice_no AS "invoiceNo",
              e.total_amount AS "totalAmount",
              CASE e.direction WHEN 'OUT' THEN e.buyer_tax_code ELSE e.seller_tax_code END AS "partnerTaxCode",
              CASE e.direction WHEN 'OUT' THEN COALESCE(NULLIF(e.buyer_name, ''), e.buyer_personal_name)
                   ELSE e.seller_name END AS "partnerName",
              e.pdf_file_key AS "pdfFileKey", e.xml_file_key AS "xmlFileKey",
              CASE WHEN jsonb_typeof(e.pdf_files) = 'array' THEN e.pdf_files END AS "pdfFiles",
              COALESCE((
                SELECT jsonb_agg(jsonb_build_object('key', a.file_key, 'name', a.file_name,
                                 'mime', a.mime_type, 'size', a.file_size) ORDER BY a.created_at, a.id)
                  FROM file_attachments a
                 WHERE a.owner_type = 'INVOICE' AND a.owner_id = e.id AND a.is_deleted = false
              ), '[]'::jsonb) AS attachments
         FROM finance_invoices e
        WHERE ${sql}
        ORDER BY e.invoice_date, e.invoice_no, e.id`,
      params,
    );
  }
}

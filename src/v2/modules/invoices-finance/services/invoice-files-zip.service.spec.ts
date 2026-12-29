import { PassThrough } from 'stream';
import { buffer as readAll } from 'stream/consumers';

import { BadRequestException, ConflictException } from '@nestjs/common';
import AdmZip from 'adm-zip';
import type { DataSource } from 'typeorm';

import type { InvoiceZipSource } from '../helpers/invoice-zip-files.helper';
import { InvoiceFilesZipService } from './invoice-files-zip.service';

const invoice = (n: number, over: Partial<InvoiceZipSource> = {}) => ({
  id: `id-${n}`,
  date: '2026-03-05',
  serialNo: 'C26T',
  invoiceNo: String(n),
  totalAmount: 100,
  partnerTaxCode: '01',
  partnerName: 'A',
  pdfFileKey: `p${n}`,
  xmlFileKey: null,
  pdfFiles: null,
  attachments: [],
  ...over,
});

function setup(
  invoices: InvoiceZipSource[],
  download: (key: string) => Promise<Buffer>,
  total = invoices.length,
) {
  const query = jest.fn(async (sql: string, _params?: unknown[]) =>
    sql.startsWith('SELECT COUNT') ? [{ total: String(total) }] : invoices,
  );
  const downloadBuffer = jest.fn(download);
  const service = new InvoiceFilesZipService(
    { query } as unknown as DataSource,
    { downloadBuffer } as never,
  );
  return { service, query, downloadBuffer };
}

describe('InvoiceFilesZipService', () => {
  it('ZIP đọc lại được, file thiếu vào báo cáo và không lộ khóa kho', async () => {
    const { service } = setup(
      [invoice(1), invoice(2), invoice(3, { pdfFileKey: null })],
      async (key) => {
        if (key === 'p2') throw new Error('NoSuchKey p2');
        return Buffer.from(`noi dung ${key}`);
      },
    );
    const output = new PassThrough();
    const done = readAll(output);
    await service.write(await service.prepare({ types: ['pdf'] }), output);

    const zip = new AdmZip(await done);
    expect(zip.getEntries().map((entry) => entry.entryName)).toEqual([
      '01 - A/20260305_C26T_1_100.pdf',
      '_FILE_LOI.txt',
    ]);
    expect(zip.readAsText('01 - A/20260305_C26T_1_100.pdf')).toBe(
      'noi dung p1',
    );
    const report = zip.readAsText('_FILE_LOI.txt');
    expect(report).toContain('C26T_2_100.pdf: không đọc được');
    expect(report).toContain('C26T_3_100.pdf: hóa đơn không có file PDF');
    expect(report).not.toContain('NoSuchKey');
  });

  it('khóa chi nhánh thì cả lọc theo kỳ lẫn theo id đều chỉ lấy hóa đơn của chi nhánh đó', async () => {
    const { service, query } = setup([invoice(1)], async () => Buffer.from(''));
    await service.preview({ types: ['pdf'], direction: 'OUT' }, 'b-dt');
    await service.preview({ types: ['pdf'], ids: ['id-1'] }, 'b-dt');
    for (const [sql, params] of query.mock.calls) {
      expect(sql).toContain('$1::uuid = ANY(e.branch_ids)');
      expect(params?.[0]).toBe('b-dt');
    }
    expect(query.mock.calls[2][1]).toEqual(['b-dt', ['id-1']]);
  });

  it('người nhận chậm thì chỉ tải trước vài file', async () => {
    const many = Array.from({ length: 40 }, (_, i) => invoice(i));
    const { service, downloadBuffer } = setup(many, async () =>
      Buffer.alloc(200_000, 1),
    );
    const output = new PassThrough({ highWaterMark: 1024 });
    const plan = await service.prepare({ types: ['pdf'] });
    const writing = service.write(plan, output);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(downloadBuffer.mock.calls.length).toBeLessThan(20);
    const zip = new AdmZip(await readAll(output));
    await writing;
    expect(zip.getEntries()).toHaveLength(40);
  });

  it('người dùng ngắt thì dừng đọc kho và kết thúc', async () => {
    const many = Array.from({ length: 40 }, (_, i) => invoice(i));
    const { service, downloadBuffer } = setup(many, async () =>
      Buffer.alloc(200_000, 1),
    );
    const error = jest.spyOn(service['logger'], 'error').mockImplementation();
    const output = new PassThrough({ highWaterMark: 1024 });
    const writing = service.write(
      await service.prepare({ types: ['pdf'] }),
      output,
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    output.destroy();
    await writing;
    const calls = downloadBuffer.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(downloadBuffer.mock.calls.length).toBe(calls);
    expect(calls).toBeLessThan(40);
    expect(error).not.toHaveBeenCalled();
  });

  it('vượt 500 hóa đơn thì báo lỗi, không đọc danh sách', async () => {
    const { service, query } = setup([], async () => Buffer.alloc(0), 501);
    await expect(service.prepare({ types: ['pdf'] })).rejects.toThrow(
      BadRequestException,
    );
    expect(query).toHaveBeenCalledTimes(1);
    await expect(service.preview({ types: ['pdf'] })).resolves.toMatchObject({
      invoiceCount: 501,
      limit: 500,
      overLimit: true,
      fileCount: 0,
    });
  });

  it('không hóa đơn nào có file thì báo lỗi', async () => {
    const { service } = setup([invoice(1, { pdfFileKey: null })], async () =>
      Buffer.alloc(0),
    );
    await expect(service.prepare({ types: ['pdf'] })).rejects.toThrow(
      'Không có hóa đơn nào có file',
    );
  });

  it('đếm trước tách file chưa biết dung lượng', async () => {
    const { service, query } = setup(
      [
        invoice(1, {
          attachments: [
            { key: 'p1', name: 'a.pdf', mime: 'application/pdf', size: 30 },
          ],
        }),
        invoice(2),
        invoice(3, { pdfFileKey: null }),
      ],
      async () => Buffer.alloc(0),
    );
    await expect(
      service.preview({
        types: ['pdf'],
        direction: 'OUT',
        date_from: '2026-03-01',
        date_to: '2026-03-31',
      }),
    ).resolves.toEqual({
      invoiceCount: 3,
      limit: 500,
      overLimit: false,
      invoicesWithFiles: 2,
      fileCount: 2,
      knownBytes: 30,
      unknownSizeCount: 1,
    });
    for (const [sql, params] of query.mock.calls) {
      expect(sql).toContain('e.invoice_date <= $3');
      expect(params).toEqual(['OUT', '2026-03-01', '2026-03-31']);
    }
  });

  it('mỗi người một lượt, xong hoặc lỗi đều nhả khóa', async () => {
    const { service } = setup([], async () => Buffer.alloc(0));
    let release!: () => void;
    const first = service.runExclusive(
      'u1',
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    await expect(service.runExclusive('u1', async () => 1)).rejects.toThrow(
      ConflictException,
    );
    await expect(service.runExclusive('u2', async () => 2)).resolves.toBe(2);
    release();
    await first;
    await expect(
      service.runExclusive('u1', async () => {
        throw new Error('x');
      }),
    ).rejects.toThrow('x');
    await expect(service.runExclusive('u1', async () => 3)).resolves.toBe(3);
  });
});

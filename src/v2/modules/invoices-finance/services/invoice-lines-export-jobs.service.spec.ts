import { BadRequestException, NotFoundException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';

import {
  describeInvoiceLinesExport,
  INVOICE_LINES_EXPORT_MAX_ROWS,
  InvoiceLinesExportJobsService,
} from './invoice-lines-export-jobs.service';
import { InvoiceLinesQueryService } from './invoice-lines-query.service';

const flush = async (service: InvoiceLinesExportJobsService, jobId: string) => {
  for (let i = 0; i < 200; i++) {
    const job = service.runner
      .listHistoryForUser('u1')
      .items.find((item) => item.jobId === jobId);
    if (job && job.status !== 'RUNNING') return job;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('job không kết thúc');
};

function setup(total: number, fail?: Error) {
  const dataSource = new DataSource({ type: 'postgres', entities: [] });
  const calls: { sql: string; params: unknown[] }[] = [];
  jest.spyOn(dataSource, 'createQueryRunner').mockReturnValue({
    query: async (sql: string, params: unknown[], structured?: boolean) => {
      calls.push({ sql, params });
      if (fail) throw fail;
      const records = sql.startsWith('SELECT COUNT(*)') ? [{ total }] : [];
      return structured ? { records } : records;
    },
    release: async () => undefined,
    connection: dataSource,
    manager: dataSource.manager,
    data: {},
  } as never);
  const service = new InvoiceLinesExportJobsService(
    new InvoiceLinesQueryService(dataSource),
  );
  return { service, calls };
}

const query = {
  direction: 'OUT',
  partner_tax_code: '0300000001',
  search: 'lốp',
  sort: 'quantity',
};

describe('InvoiceLinesExportJobsService', () => {
  let service: InvoiceLinesExportJobsService;
  afterEach(() => service.onModuleDestroy());

  it('hai sheet dùng cùng bộ lọc của bảng, chỉ chủ job tải được', async () => {
    const made = setup(3);
    service = made.service;
    const { jobId } = service.start(query, 'u1');
    expect(await flush(service, jobId)).toMatchObject({ status: 'COMPLETED' });

    expect(made.calls).toHaveLength(3);
    for (const { params } of made.calls)
      expect(params).toEqual(['OUT', '0300000001', '%lop%']);
    expect(
      made.calls.some(({ sql }) => /ORDER BY l\.quantity ASC/.test(sql)),
    ).toBe(true);

    const file = service.runner.getReadyFile(jobId, 'u1');
    expect(file.fileName).toMatch(/^Bang_ke_HHDV_0300000001_.+\.xlsx$/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(file.buffer as never);
    expect(wb.worksheets).toHaveLength(2);
    expect(() => service.runner.getReadyFile(jobId, 'u2')).toThrow(
      NotFoundException,
    );
    expect(service.start(query, 'u1')).toMatchObject({ jobId, reused: true });
  });

  it('quá giới hạn thì báo lỗi, không đọc dòng', async () => {
    const made = setup(INVOICE_LINES_EXPORT_MAX_ROWS + 1);
    service = made.service;
    await expect(service.build(query)).rejects.toThrow(BadRequestException);
    expect(made.calls).toHaveLength(1);
  });

  it('lỗi nội bộ không lộ ra ngoài', async () => {
    service = setup(0, new Error('password=abc')).service;
    jest.spyOn(service['logger'], 'error').mockImplementation();
    const { jobId } = service.start(query, 'u1');
    const job = await flush(service, jobId);
    expect(job.status).toBe('FAILED');
    expect(job.message).not.toContain('password');
  });

  it('mô tả phạm vi và cột đang lọc', () => {
    service = setup(0).service;
    expect(
      describeInvoiceLinesExport({
        ...query,
        column_filters: JSON.stringify({ unit: ['Cái'], hacked: ['x'] }),
      }),
    ).toBe(
      'MST đối tác: 0300000001 · Hóa đơn bán ra · Tìm kiếm: lốp · Đang lọc theo: ĐVT',
    );
  });

  it('dòng mô tả file ghi Kỳ đang lọc', () => {
    expect(
      describeInvoiceLinesExport({
        direction: 'IN',
        date_ranges: JSON.stringify({
          periodDate: { from: '2026-12-01', to: '2026-12-31' },
        }),
      }),
    ).toBe('Hóa đơn mua vào · Kỳ: 2026-12-01 – 2026-12-31');
  });
});

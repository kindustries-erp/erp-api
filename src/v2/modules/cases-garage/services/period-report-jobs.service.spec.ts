import {
  BadRequestException,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PeriodReportJobsService } from './period-report-jobs.service';

const flush = () => new Promise((resolve) => setImmediate(resolve));
const NOV = { from: '2026-11-01', to: '2026-11-30' };

describe('PeriodReportJobsService', () => {
  const build = jest.fn();
  let service: PeriodReportJobsService;

  beforeEach(() => {
    build.mockReset().mockResolvedValue(Buffer.from('xlsx'));
    service = new PeriodReportJobsService({ build } as never);
  });
  afterEach(() => {
    service.onModuleDestroy();
    jest.restoreAllMocks();
  });

  it('chạy nền theo chi nhánh, kỳ, mục (thứ tự chuẩn); tải được file đúng người', async () => {
    const { jobId } = service.start(
      'B1',
      { ...NOV, reportSections: ['cashflow', 'pnl'] },
      'u1',
    );
    await flush();
    expect(build).toHaveBeenCalledWith(
      'B1',
      { ...NOV, sections: ['pnl', 'cashflow'] },
      expect.any(Function),
    );
    const file = service.runner.getReadyFile(jobId, 'u1');
    expect(file.buffer.toString()).toBe('xlsx');
    expect(file.fileName).toMatch(
      /^Bao_cao_Garage_Loi_nhuan_Thu_chi_20261101-20261130_\d{8}_\d{6}\.xlsx$/,
    );
    expect(() => service.runner.getReadyFile(jobId, 'u2')).toThrow();
  });

  it('thiếu mục thì đủ 5 mục chuẩn; tái dùng file khi chỉ khác thứ tự mục', async () => {
    service.start('B1', NOV, 'u1');
    await flush();
    expect(build.mock.calls[0][1].sections).toHaveLength(5);

    const a = service.start(
      'B1',
      { ...NOV, reportSections: ['pnl', 'overdue'] },
      'u1',
    );
    await flush();
    const b = service.start(
      'B1',
      { ...NOV, reportSections: ['overdue', 'pnl'] },
      'u1',
    );
    expect(b).toMatchObject({ jobId: a.jobId, reused: true });
    expect(build).toHaveBeenCalledTimes(2);
  });

  it.each<[string, string | undefined, object]>([
    ['chi nhánh khác', 'B2', NOV],
    ['mọi chi nhánh', undefined, NOV],
    ['kỳ khác', 'B1', { from: '2026-10-01', to: '2026-10-31' }],
  ])('không dùng lại file: %s', async (_name, branchId, dto) => {
    const first = service.start('B1', NOV, 'u1');
    await flush();
    expect(service.start(branchId, dto, 'u1').jobId).not.toBe(first.jobId);
  });

  it('từ ngày sau đến ngày thì từ chối, không chạy job', () => {
    expect(() =>
      service.start('B1', { from: '2026-12-01', to: '2026-11-30' }, 'u1'),
    ).toThrow(BadRequestException);
    expect(build).not.toHaveBeenCalled();
  });

  it('lỗi nội bộ: không trả chi tiết cho client, có ghi log', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    build.mockRejectedValue(new Error('relation x does not exist'));
    service.start('B1', NOV, 'u1');
    await flush();
    const [item] = service.runner.listHistoryForUser('u1').items;
    expect(item.status).toBe('FAILED');
    expect(item.message).toBe('Xuất báo cáo kỳ thất bại. Vui lòng thử lại.');
    expect(log).toHaveBeenCalledWith(
      'Xuất báo cáo kỳ lỗi',
      expect.stringContaining('relation x does not exist'),
    );
  });

  it('lỗi HTTP giữ nguyên thông điệp', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    build.mockRejectedValue(new UnprocessableEntityException('Kỳ quá dài'));
    service.start('B1', NOV, 'u1');
    await flush();
    expect(service.runner.listHistoryForUser('u1').items[0].message).toBe(
      'Kỳ quá dài',
    );
  });
});

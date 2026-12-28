import { BadRequestException, Logger } from '@nestjs/common';
import type { ExportCasesDto } from '../dto/case-export.dto';
import { CaseExportJobsService } from './case-export-jobs.service';

const flush = () => new Promise((resolve) => setImmediate(resolve));
const DTO: ExportCasesDto = { mode: 'by-current-filter' };

describe('CaseExportJobsService', () => {
  const build = jest.fn();
  const buildProfit = jest.fn();
  let service: CaseExportJobsService;

  beforeEach(() => {
    build
      .mockReset()
      .mockResolvedValue({ buffer: Buffer.from('xlsx'), caseCount: 1 });
    buildProfit
      .mockReset()
      .mockResolvedValue({ buffer: Buffer.from('profit'), caseCount: 1 });
    service = new CaseExportJobsService(
      { build } as never,
      { build: buildProfit } as never,
    );
  });
  afterEach(() => {
    service.onModuleDestroy();
    jest.restoreAllMocks();
  });

  it('chạy nền theo chi nhánh và điều kiện, tải được file', async () => {
    const { jobId } = service.start('B1', DTO, 'u1');
    await flush();
    expect(build).toHaveBeenCalledWith('B1', DTO);
    const file = service.runner.getReadyFile(jobId, 'u1');
    expect(file.buffer.toString()).toBe('xlsx');
    expect(file.fileName).toMatch(/_theo_bo_loc_\d{8}_\d{6}\.xlsx$/);
    expect(() => service.runner.getReadyFile(jobId, 'u2')).toThrow();
  });

  it('mẫu lợi nhuận dùng bộ dựng riêng, không dùng lại file bảng kê cùng kỳ', async () => {
    const period: ExportCasesDto = {
      mode: 'by-period',
      date_from: '2026-12-01',
      date_to: '2026-12-31',
    };
    const cases = service.start('B1', period, 'u1');
    await flush();
    const dto: ExportCasesDto = { ...period, template: 'profit' };
    const profit = service.start('B1', dto, 'u1');
    await flush();
    expect(profit.jobId).not.toBe(cases.jobId);
    expect(buildProfit).toHaveBeenCalledWith('B1', dto);
    expect(build).toHaveBeenCalledTimes(1);
    const file = service.runner.getReadyFile(profit.jobId, 'u1');
    expect(file.buffer.toString()).toBe('profit');
    expect(file.fileName).toMatch(/^Bao_cao_loi_nhuan_chi_tiet_/);
  });

  it('mẫu lợi nhuận từ chối xuất theo bộ lọc hiện tại', () => {
    expect(() =>
      service.start('B1', { ...DTO, template: 'profit' }, 'u1'),
    ).toThrow(BadRequestException);
  });

  it('tái dùng file khi chỉ khác thứ tự khóa JSON và thứ tự cột', async () => {
    const a = {
      ...DTO,
      column_filters: '{"a":["1"],"b":["2"]}',
      selectedColumns: ['x', 'y'],
    };
    const b = {
      ...DTO,
      column_filters: '{ "b": ["2"], "a": ["1"] }',
      selectedColumns: ['y', 'x'],
    };
    const first = service.start('B1', a, 'u1');
    await flush();
    const second = service.start('B1', b, 'u1');
    expect(second).toMatchObject({ jobId: first.jobId, reused: true });
    expect(build).toHaveBeenCalledTimes(1);
  });

  it.each<[string, string | undefined, ExportCasesDto]>([
    ['chi nhánh khác', 'B2', DTO],
    ['mọi chi nhánh', undefined, DTO],
    ['điều kiện khác', 'B1', { ...DTO, search: '51A' }],
  ])('không dùng lại file: %s', async (_name, branchId, dto) => {
    const first = service.start('B1', DTO, 'u1');
    await flush();
    const second = service.start(branchId, dto, 'u1');
    expect(second.jobId).not.toBe(first.jobId);
  });

  it('lỗi nội bộ: không trả chi tiết cho client, có ghi log', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    build.mockRejectedValue(new Error('column x does not exist'));
    const { jobId } = service.start('B1', DTO, 'u1');
    await flush();
    const [item] = service.runner.listHistoryForUser('u1').items;
    expect(item.status).toBe('FAILED');
    expect(item.message).toBe('Xuất Excel thất bại. Vui lòng thử lại.');
    expect(() => service.runner.getReadyFile(jobId, 'u1')).toThrow(
      'Xuất Excel thất bại',
    );
    expect(log).toHaveBeenCalledWith(
      'Xuất Excel vụ việc lỗi',
      expect.stringContaining('column x does not exist'),
    );
  });

  it('lỗi dữ liệu vào (HTTP) giữ nguyên thông điệp', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    build.mockRejectedValue(new BadRequestException('Bộ lọc không hợp lệ'));
    service.start('B1', DTO, 'u1');
    await flush();
    expect(service.runner.listHistoryForUser('u1').items[0].message).toBe(
      'Bộ lọc không hợp lệ',
    );
  });
});

import { BadRequestException, NotFoundException } from '@nestjs/common';

import { parseReconciliationFile } from './helpers/reconciliation-finance-parse.helper';
import { ReconciliationFinanceService } from './reconciliation-finance.service';

jest.mock('./helpers/reconciliation-finance-parse.helper', () => ({
  parseReconciliationFile: jest.fn(),
}));

const caller = { userId: 'u1', branchId: 'b1' };
const file = { originalname: 'a.xlsx', buffer: Buffer.from('x') };

function setup() {
  const access = {
    assertSource: jest.fn(),
    visibleVouchers: jest.fn(async () => [{ id: 'v1' }]),
    allowedSources: jest.fn(async () => ['BANK', 'CASH']),
  };
  const exporter = { export: jest.fn() };
  const uploader = { preview: jest.fn() };
  const applier = {
    apply: jest.fn(async () => ({ data: { applied: 1 }, issues: [] })),
    revert: jest.fn(),
    discard: jest.fn(),
  };
  const files = {
    read: jest.fn(),
    readResult: jest.fn(),
    storeResult: jest.fn(),
  };
  const query = {
    require: jest.fn(async () => ({ kind: 'EXPORT', sourceType: 'BANK' })),
    entityIds: jest.fn(() => ['v1']),
    history: jest.fn(),
  };
  const service = new ReconciliationFinanceService(
    access as never,
    exporter as never,
    uploader as never,
    applier as never,
    query as never,
    files as never,
  );
  return { service, access, exporter, uploader, applier, query, files };
}

describe('ReconciliationFinanceService', () => {
  it('tải file theo chi nhánh đang chọn; khoảng ngày ngược thì từ chối', async () => {
    const { service, exporter } = setup();
    const dto = {
      sourceType: 'BANK' as const,
      dateFrom: '2026-01-01',
      dateTo: '2026-01-31',
    };
    await service.export(caller, dto);
    expect(exporter.export).toHaveBeenCalledWith(
      { ...dto, accountId: null, branchId: 'b1' },
      'u1',
    );
    await expect(
      service.export(caller, { ...dto, dateTo: '2025-01-01' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('upload: thiếu file hoặc mã lô không phải lô tải xuống thì từ chối', async () => {
    const { service, query } = setup();
    await expect(service.preview(caller, undefined)).rejects.toThrow(
      'Chưa chọn file',
    );
    (parseReconciliationFile as jest.Mock).mockResolvedValue({ batchId: 'x' });
    query.require.mockResolvedValueOnce({ kind: 'UPLOAD', sourceType: 'BANK' });
    await expect(service.preview(caller, file)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('upload hợp lệ: chỉ giao các dòng tiền còn thấy được', async () => {
    const { service, uploader } = setup();
    (parseReconciliationFile as jest.Mock).mockResolvedValue({ batchId: 'x' });
    await service.preview(caller, file);
    expect(uploader.preview.mock.calls[0][0].visibleIds).toEqual(
      new Set(['v1']),
    );
  });

  it('lô có dòng tiền ngoài chi nhánh thì 404, không áp', async () => {
    const { service, access, applier } = setup();
    access.visibleVouchers.mockResolvedValueOnce([]);
    await expect(service.apply(caller, 'b', ['c'])).rejects.toThrow(
      NotFoundException,
    );
    expect(applier.apply).not.toHaveBeenCalled();
  });

  it('lịch sử chỉ lấy nguồn được phép', async () => {
    const { service, query } = setup();
    await service.history(caller, { sourceType: 'CASH' });
    expect(query.history).toHaveBeenCalledWith(['CASH'], 1, 20);
  });

  it('áp xong lưu file kết quả; lưu lỗi thì lần áp vẫn trả FlowResult', async () => {
    const { service, applier, files } = setup();
    await expect(service.apply(caller, 'b', ['c'])).resolves.toMatchObject({
      data: { applied: 1 },
    });
    expect(files.storeResult).toHaveBeenCalledTimes(1);
    files.storeResult.mockRejectedValueOnce(new Error('s3'));
    await expect(service.apply(caller, 'b', ['c'])).resolves.toMatchObject({
      data: { applied: 1 },
    });
    expect(applier.apply).toHaveBeenCalledTimes(2);
  });

  it('bỏ lô kiểm quyền UPDATE theo nguồn lô; file variant result đọc file kết quả', async () => {
    const { service, applier, files, access } = setup();
    await service.discard(caller, 'b');
    expect(applier.discard).toHaveBeenCalledWith('b', {
      userId: 'u1',
      branchId: 'b1',
    });
    expect(access.assertSource).toHaveBeenCalledWith(caller, 'BANK', 'update');
    await service.file(caller, 'b', 'result');
    expect(files.readResult).toHaveBeenCalled();
    await service.file(caller, 'b');
    expect(files.read).toHaveBeenCalled();
  });

  it('lô làm trên web: áp xong không lưu file, tải file thì từ chối', async () => {
    const { service, query, files } = setup();
    query.require.mockResolvedValue({
      kind: 'UPLOAD',
      sourceType: 'BANK',
      channel: 'WEB',
    } as never);
    await service.apply(caller, 'b', ['c']);
    expect(files.storeResult).not.toHaveBeenCalled();
    await expect(service.file(caller, 'b', 'result')).rejects.toThrow(
      BadRequestException,
    );
  });
});

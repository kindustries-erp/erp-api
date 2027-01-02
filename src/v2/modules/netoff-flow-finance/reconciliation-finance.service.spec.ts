import { BadRequestException, NotFoundException } from '@nestjs/common';

import { ReconciliationFinanceService } from './reconciliation-finance.service';

const caller = { userId: 'u1', branchId: 'b1' };

function setup() {
  const access = {
    assertSource: jest.fn(),
    visibleVouchers: jest.fn(async () => [{ id: 'v1' }]),
    allowedSources: jest.fn(async () => ['BANK', 'CASH']),
  };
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
    applier as never,
    query as never,
    files as never,
  );
  return { service, access, applier, query, files };
}

describe('ReconciliationFinanceService', () => {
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

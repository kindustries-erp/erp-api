import { BadRequestException, ForbiddenException } from '@nestjs/common';

import { ErpAction } from '@/v2/core/platform/rbac';

import { ReconciliationFinanceService } from './reconciliation-finance.service';

const caller = { userId: 'u1', branchId: 'b1' };

function setup() {
  const access = {
    assertSource: jest.fn(),
    assertInvoiceUpdate: jest.fn(),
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
    require: jest.fn(async () => ({
      kind: 'EXPORT',
      sourceType: 'BANK',
      changes: [] as object[],
    })),
    history: jest.fn(),
    compare: jest.fn(),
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
  it('lô có sửa hóa đơn mà thiếu quyền sửa hóa đơn thì 403, không áp, không hoàn tác', async () => {
    const { service, access, applier, query } = setup();
    access.assertInvoiceUpdate.mockRejectedValue(new ForbiddenException());
    query.require.mockResolvedValue({
      kind: 'UPLOAD',
      sourceType: 'BANK',
      changes: [{ field: 'invoicePurpose' }],
    });
    await expect(service.apply(caller, 'b', ['c'])).rejects.toThrow(
      ForbiddenException,
    );
    await expect(service.revert(caller, 'b', true)).rejects.toThrow(
      ForbiddenException,
    );
    expect(applier.apply).not.toHaveBeenCalled();
    expect(applier.revert).not.toHaveBeenCalled();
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
      branchId: undefined,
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
      changes: [],
    } as never);
    await service.apply(caller, 'b', ['c']);
    expect(files.storeResult).not.toHaveBeenCalled();
    await expect(service.file(caller, 'b', 'result')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('so sánh cần quyền xem ở cả hai lô; thiếu một thì 403', async () => {
    const { service, access, query } = setup();
    await service.compare(caller, 'a', 'b');
    expect(access.assertSource.mock.calls.map((c) => c[2])).toEqual([
      ErpAction.READ,
      ErpAction.READ,
    ]);
    expect(query.compare).toHaveBeenCalledTimes(1);
    access.assertSource
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ForbiddenException());
    await expect(service.compare(caller, 'a', 'b')).rejects.toThrow(
      ForbiddenException,
    );
    expect(query.compare).toHaveBeenCalledTimes(1);
  });
});

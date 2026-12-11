import {
  TransactionImportService,
  withImportBranch,
} from './transaction-import.service';

describe('withImportBranch', () => {
  const dtos = [{ sourceType: 'BANK', amount: 100 } as any];

  it('gán chi nhánh đã chọn cho mọi giao dịch', () => {
    const [dto] = withImportBranch(dtos, 'branch-1');
    expect(dto.branchId).toBe('branch-1');
    expect(dto.branchIds).toEqual(['branch-1']);
  });

  it('không chọn chi nhánh thì giao dịch không có chi nhánh', () => {
    const [dto] = withImportBranch(dtos, undefined);
    expect(dto.branchId).toBeUndefined();
    expect(dto.branchIds).toEqual([]);
  });
});

describe('TransactionImportService.rollbackBatch: chiếu V1 → V2', () => {
  it('xóa mềm cả lô rồi chiếu lô sang V2', async () => {
    const repo = {
      find: jest.fn().mockResolvedValue([{ id: 'a' }, { id: 'b' }]),
      update: jest.fn().mockResolvedValue(undefined),
    };
    const projector = {
      projectSafely: jest.fn(),
      projectImportBatchSafely: jest.fn().mockResolvedValue(undefined),
    };
    const service = new TransactionImportService(
      {} as any,
      repo as any,
      projector as any,
    );

    await expect(service.rollbackBatch('batch-1')).resolves.toEqual({
      success: true,
      rolledBackCount: 2,
    });
    expect(repo.update).toHaveBeenCalledWith(
      { importBatchId: 'batch-1' },
      { isDeleted: true },
    );
    expect(projector.projectImportBatchSafely).toHaveBeenCalledWith('batch-1');
  });

  it('lô không tồn tại thì báo lỗi, không chiếu', async () => {
    const repo = { find: jest.fn().mockResolvedValue([]), update: jest.fn() };
    const projector = { projectImportBatchSafely: jest.fn() };
    const service = new TransactionImportService(
      {} as any,
      repo as any,
      projector as any,
    );
    await expect(service.rollbackBatch('x')).rejects.toThrow('Batch not found');
    expect(projector.projectImportBatchSafely).not.toHaveBeenCalled();
  });
});

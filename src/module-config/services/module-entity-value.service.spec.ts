import { BadRequestException } from '@nestjs/common';
import { ModuleEntityValueService } from './module-entity-value.service';

describe('ModuleEntityValueService.saveEntityValues', () => {
  const build = () => {
    const dataSource: any = { transaction: jest.fn() };
    const projector: any = { projectSafely: jest.fn() };
    const service = new ModuleEntityValueService(
      {} as any,
      {} as any,
      {} as any,
      dataSource,
      projector,
    );
    return { service, dataSource, projector };
  };

  it('từ chối GARAGE_CASE (module có registry), không mở transaction', async () => {
    const { service, dataSource } = build();
    await expect(
      service.saveEntityValues('garage_case', 'id-1', {} as any),
    ).rejects.toThrow(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('module khác vẫn đi vào transaction như cũ', async () => {
    const { service, dataSource } = build();
    dataSource.transaction.mockResolvedValue({ ok: true });
    await service.saveEntityValues('BOM', 'id-1', {} as any);
    expect(dataSource.transaction).toHaveBeenCalled();
  });

  it('BANK_TXN chiếu sang dòng tiền v2 sau khi commit, module khác thì không', async () => {
    const { service, dataSource, projector } = build();
    dataSource.transaction.mockResolvedValue(undefined);
    await service.saveEntityValues('BOM', 'id-1', {} as any);
    expect(projector.projectSafely).not.toHaveBeenCalled();
    await service.saveEntityValues('bank_txn', 'id-2', {} as any);
    expect(projector.projectSafely).toHaveBeenCalledWith(['id-2']);
  });

  it('BANK_TXN lỗi transaction thì không chiếu', async () => {
    const { service, dataSource, projector } = build();
    dataSource.transaction.mockRejectedValue(new Error('x'));
    await expect(
      service.saveEntityValues('BANK_TXN', 'id-2', {} as any),
    ).rejects.toThrow('x');
    expect(projector.projectSafely).not.toHaveBeenCalled();
  });
});

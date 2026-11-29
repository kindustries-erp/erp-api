import { Logger, NotFoundException } from '@nestjs/common';
import {
  mirrorCaseConfig,
  refreshCaseDebts,
} from './legacy-case-config.mirror';

const manager = (affected = 1) => {
  const update = jest.fn().mockResolvedValue({ affected });
  return { update, m: { update } as never };
};

describe('mirrorCaseConfig', () => {
  it('đổi sang tên property V1 và bỏ field ngoài danh sách ERP', async () => {
    const { m, update } = manager();
    await mirrorCaseConfig(m, 'id1', {
      internalNotes: 'ghi chú',
      excludeFromDebt: true,
      categoryId: null,
      licensePlate: '51A',
      revenue: '1',
    });
    expect(update).toHaveBeenCalledWith(
      expect.anything(),
      { id: 'id1' },
      { erpNotes: 'ghi chú', excludeFromDebt: true, categoryId: null },
    );
  });

  it('không có field ERP thì không ghi', async () => {
    const { m, update } = manager();
    await mirrorCaseConfig(m, 'id1', { licensePlate: '51A' });
    expect(update).not.toHaveBeenCalled();
  });

  it('thiếu dòng V1 thì ném lỗi để rollback', async () => {
    const { m } = manager(0);
    await expect(
      mirrorCaseConfig(m, 'id1', { classification: 'OJ' }),
    ).rejects.toThrow(NotFoundException);
  });
});

describe('refreshCaseDebts', () => {
  it('gọi cổng sổ nợ theo id vụ việc', async () => {
    const projectCase = jest.fn().mockResolvedValue(undefined);
    const moduleRef = { get: () => ({ projectCase }) } as never;
    await refreshCaseDebts(moduleRef, new Logger('t'), 'id1');
    expect(projectCase).toHaveBeenCalledWith('id1');
  });

  it('lỗi sổ nợ không ném ra ngoài', async () => {
    const logger = new Logger('t');
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const moduleRef = {
      get: () => ({ projectCase: () => Promise.reject(new Error('x')) }),
    } as never;
    await expect(
      refreshCaseDebts(moduleRef, logger, 'id1'),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});

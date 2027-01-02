import { BadRequestException } from '@nestjs/common';
import { BranchManagement } from '../entities/branch-management.entity';
import { BranchUnit } from '../entities/branch-unit.entity';
import { BranchUnitService } from './branch-unit.service';

const PQ = {
  id: 'pq',
  name: 'Phổ Quang',
  isActive: true,
  isGarageDefault: true,
};
const LVL = { id: 'lvl', name: 'Lê Văn Lương', isActive: true };
const OLD = { id: 'old', name: 'Cũ', isActive: false };

describe('BranchUnitService', () => {
  const tx = { find: jest.fn(), update: jest.fn(), upsert: jest.fn() };
  const manager = {
    query: jest.fn(),
    transaction: jest.fn((run: (m: typeof tx) => unknown) => run(tx)),
  };
  const service = new BranchUnitService({ manager } as never);

  beforeEach(() => {
    jest.clearAllMocks();
    tx.find.mockResolvedValue([LVL, OLD, PQ]);
  });

  it('trả đủ nhóm theo thứ tự menu; Garage theo quy tắc chứng từ, nhóm chưa chọn là null', async () => {
    manager.query.mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('AS "unitKey"')
          ? [{ unitKey: 'dao-tri', branchId: 'dt', branchName: 'Đào Trí' }]
          : [{ id: 'pq', name: 'Phổ Quang' }],
      ),
    );
    await expect(service.findAll()).resolves.toEqual([
      { unitKey: 'garage', branchId: 'pq', branchName: 'Phổ Quang' },
      { unitKey: 'dao-tri', branchId: 'dt', branchName: 'Đào Trí' },
      { unitKey: 'le-van-luong', branchId: null, branchName: null },
    ]);
  });

  it('đổi Garage: ghi nhóm, rồi bỏ cờ cũ trước khi đặt cờ mới', async () => {
    await expect(service.assign('garage', 'lvl', 'u1')).resolves.toEqual({
      unitKey: 'garage',
      branchId: 'lvl',
      branchName: 'Lê Văn Lương',
    });
    expect(tx.upsert).toHaveBeenCalledWith(
      BranchUnit,
      expect.objectContaining({
        unitKey: 'garage',
        branchId: 'lvl',
        updatedBy: 'u1',
      }),
      ['unitKey'],
    );
    expect(tx.update.mock.calls).toEqual([
      [BranchManagement, { isGarageDefault: true }, { isGarageDefault: false }],
      [BranchManagement, 'lvl', { isGarageDefault: true }],
    ]);
  });

  it('đổi nhóm khác không đụng cờ của garage', async () => {
    await service.assign('dao-tri', 'lvl');
    expect(tx.upsert).toHaveBeenCalledTimes(1);
    expect(tx.update).not.toHaveBeenCalled();
  });

  it.each(['khong-co', 'old'])('400 với chi nhánh %s', async (id) => {
    await expect(service.assign('garage', id)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(tx.upsert).not.toHaveBeenCalled();
  });
});

import { BadRequestException, ConflictException } from '@nestjs/common';
import { BranchManagement } from '../entities/branch-management.entity';
import { BranchManagementCommandService } from './branch-management-command.service';

const PQ = {
  id: 'pq',
  name: 'Phổ Quang',
  isActive: true,
  isGarageDefault: true,
};
const LVL = {
  id: 'lvl',
  name: 'Lê Văn Lương',
  isActive: true,
  isGarageDefault: false,
};
const OLD = { id: 'old', name: 'Cũ', isActive: false, isGarageDefault: false };

describe('BranchManagementCommandService', () => {
  const tx = { find: jest.fn(), update: jest.fn() };
  const repository = {
    findOne: jest.fn(),
    update: jest.fn(),
    manager: {
      query: jest.fn(),
      transaction: jest.fn((run: (m: typeof tx) => unknown) => run(tx)),
    },
  };
  const references = { findReferences: jest.fn() };
  const service = new BranchManagementCommandService(
    repository as never,
    references as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    references.findReferences.mockResolvedValue([]);
    repository.findOne.mockResolvedValue(LVL);
    repository.manager.query.mockResolvedValue([{ id: PQ.id, name: PQ.name }]);
    tx.find.mockResolvedValue([LVL, OLD, PQ]);
  });

  it('xóa mềm qua repository, chặn khi cổng tham chiếu báo còn dùng', async () => {
    await service.remove('lvl');
    expect(repository.update).toHaveBeenCalledWith('lvl', {
      isDeleted: true,
      isActive: false,
    });

    references.findReferences.mockResolvedValue([
      { table: 'finance_cash_books', count: 1 },
    ]);
    await expect(service.remove('lvl')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  describe('chi nhánh đang là mặc định của garage', () => {
    beforeEach(() => repository.findOne.mockResolvedValue(PQ));

    it('không xóa, không ngưng hoạt động được', async () => {
      await expect(service.remove('pq')).rejects.toBeInstanceOf(
        ConflictException,
      );
      await expect(
        service.update('pq', { is_active: false }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('vẫn đổi được mã và tên', async () => {
      await service.update('pq', { code: 'PQ2', name: 'PQ', is_active: true });
      expect(repository.update).toHaveBeenCalledWith(
        'pq',
        expect.objectContaining({ code: 'PQ2' }),
      );
    });

    it('vốn đã ngưng hoạt động thì sửa thông tin không bị chặn', async () => {
      repository.findOne.mockResolvedValue({ ...PQ, isActive: false });
      await service.update('pq', { name: 'PQ', is_active: false });
      expect(repository.update).toHaveBeenCalled();
    });
  });

  it('ngưng hoạt động chi nhánh khác thì được', async () => {
    await service.update('lvl', { is_active: false });
    expect(repository.update).toHaveBeenCalled();
  });

  describe('setGarageDefault', () => {
    it('bỏ cờ cũ trước rồi mới đặt cờ mới, trong một transaction', async () => {
      await expect(service.setGarageDefault('lvl')).resolves.toEqual({
        branchId: 'lvl',
        branchName: 'Lê Văn Lương',
      });
      expect(repository.manager.transaction).toHaveBeenCalledTimes(1);
      expect(tx.update.mock.calls).toEqual([
        [
          BranchManagement,
          { isGarageDefault: true },
          { isGarageDefault: false },
        ],
        [BranchManagement, 'lvl', { isGarageDefault: true }],
      ]);
    });

    it('chọn lại chi nhánh đang áp dụng thì không ghi', async () => {
      await service.setGarageDefault('pq');
      expect(tx.update).not.toHaveBeenCalled();
    });

    it.each(['khong-co', 'old'])('400 với chi nhánh %s', async (id) => {
      await expect(service.setGarageDefault(id)).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(tx.update).not.toHaveBeenCalled();
    });
  });
});

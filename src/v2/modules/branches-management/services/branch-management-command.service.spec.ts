import { ConflictException } from '@nestjs/common';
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

describe('BranchManagementCommandService', () => {
  const repository = {
    findOne: jest.fn(),
    update: jest.fn(),
    manager: {
      query: jest.fn(),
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
    repository.manager.query.mockImplementation((sql: string) =>
      Promise.resolve(
        sql.includes('AS "unitKey"')
          ? [{ unitKey: 'dao-tri', branchId: 'dt', branchName: 'Đào Trí' }]
          : [{ id: PQ.id, name: PQ.name }],
      ),
    );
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

  it('chi nhánh của nhóm Đào Trí cũng bị chặn và báo đúng tên nhóm', async () => {
    repository.findOne.mockResolvedValue({ id: 'dt', isActive: true });
    await expect(service.remove('dt')).rejects.toThrow(/nhóm Đào Trí/);
    await expect(
      service.update('dt', { is_active: false }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('ngưng hoạt động chi nhánh khác thì được', async () => {
    await service.update('lvl', { is_active: false });
    expect(repository.update).toHaveBeenCalled();
  });
});

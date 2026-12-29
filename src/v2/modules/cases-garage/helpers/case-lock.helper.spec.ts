import { CaseGarage } from '../entities/case-garage.entity';
import { lockCases } from './case-lock.helper';

describe('lockCases', () => {
  const setup = () => {
    const find = jest.fn().mockResolvedValue([]);
    const getRepository = jest.fn(() => ({ find }));
    return { find, getRepository, manager: { getRepository } as never };
  };

  it('khóa một lần, bỏ trùng và bỏ rỗng, theo thứ tự id', async () => {
    const { find, getRepository, manager } = setup();
    await lockCases(manager, ['b', null, 'a', 'b', undefined]);
    expect(getRepository).toHaveBeenCalledWith(CaseGarage);
    expect(find).toHaveBeenCalledTimes(1);
    expect(find.mock.calls[0][0]).toMatchObject({
      where: { id: { value: ['a', 'b'] } },
      order: { id: 'ASC' },
      lock: { mode: 'pessimistic_write' },
    });
  });

  it('không có phiếu dịch vụ thì không truy vấn', async () => {
    const { find, manager } = setup();
    await lockCases(manager, [null]);
    expect(find).not.toHaveBeenCalled();
  });
});

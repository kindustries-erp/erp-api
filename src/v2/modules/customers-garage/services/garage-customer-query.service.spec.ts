import { NotFoundException } from '@nestjs/common';
import { Repository } from 'typeorm';

import { GarageCustomer } from '../entities/garage-customer.entity';
import { GarageCustomerType } from '../enums/garage-customer-type.enum';
import { GarageCustomerQueryService } from './garage-customer-query.service';

const makeRepo = () => {
  const qb = {
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    take: jest.fn().mockReturnThis(),
    orderBy: jest.fn().mockReturnThis(),
    addOrderBy: jest.fn().mockReturnThis(),
    getMany: jest.fn().mockResolvedValue([]),
  };
  const repo = {
    createQueryBuilder: jest.fn(() => qb),
    findOne: jest.fn().mockResolvedValue(null),
  };
  return { repo: repo as unknown as Repository<GarageCustomer>, qb, raw: repo };
};

describe('GarageCustomerQueryService', () => {
  it.each([
    ['0912', '84912%'],
    ['912', '84912%'],
    ['+84 912 34', '8491234%'],
  ])('suggest(%s) tìm SĐT theo phần đầu %s', async (q, expected) => {
    const { repo, qb } = makeRepo();
    await new GarageCustomerQueryService(repo).suggest(q, 8);

    expect(qb.andWhere).toHaveBeenCalledWith('c.phone LIKE :phone', {
      phone: expected,
    });
    expect(qb.take).toHaveBeenCalledWith(8);
  });

  it('suggest theo tên thì tìm tên bỏ dấu', async () => {
    const { repo, qb } = makeRepo();
    await new GarageCustomerQueryService(repo).suggest('Nguyễn An');

    expect(qb.andWhere).toHaveBeenCalledWith('c.nameSearch LIKE :name', {
      name: '%nguyen an%',
    });
  });

  it('suggest có customerType thì chỉ lấy khách loại đó', async () => {
    const { repo, qb } = makeRepo();
    await new GarageCustomerQueryService(repo).suggest(
      'Bảo Việt',
      8,
      GarageCustomerType.INSURER,
    );

    expect(qb.andWhere).toHaveBeenCalledWith('c.customerType = :customerType', {
      customerType: GarageCustomerType.INSURER,
    });
  });

  it('suggest có customerType mà chưa gõ thì liệt kê khách loại đó, không lọc chữ', async () => {
    const { repo, qb } = makeRepo();
    await new GarageCustomerQueryService(repo).suggest(
      '',
      20,
      GarageCustomerType.INSURER,
    );

    expect(qb.andWhere).toHaveBeenCalledTimes(1);
    expect(qb.andWhere).toHaveBeenCalledWith('c.customerType = :customerType', {
      customerType: GarageCustomerType.INSURER,
    });
    expect(qb.take).toHaveBeenCalledWith(20);
  });

  it('suggest không có customerType thì không lọc loại', async () => {
    const { repo, qb } = makeRepo();
    await new GarageCustomerQueryService(repo).suggest('Bảo Việt');

    expect(qb.andWhere).not.toHaveBeenCalledWith(
      'c.customerType = :customerType',
      expect.anything(),
    );
  });

  it('suggest quá ngắn thì trả rỗng, không query', async () => {
    const { repo, raw } = makeRepo();
    await expect(
      new GarageCustomerQueryService(repo).suggest('09'),
    ).resolves.toEqual([]);
    expect(raw.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('lookup chuẩn hóa SĐT trước khi tra', async () => {
    const { repo, raw } = makeRepo();
    await new GarageCustomerQueryService(repo).lookup('0912 345 678');

    expect(raw.findOne).toHaveBeenCalledWith({
      where: { phone: '84912345678', isDeleted: false },
    });
  });

  it('findOne không thấy thì 404', async () => {
    const { repo } = makeRepo();
    await expect(
      new GarageCustomerQueryService(repo).findOne('x'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

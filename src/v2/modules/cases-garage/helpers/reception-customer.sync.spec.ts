import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

import { VehicleReceptionGarage } from '../entities/vehicle-reception.entity';
import {
  linkReceptionCase,
  snapshotCustomer,
  syncReceptionCustomer,
} from './reception-customer.sync';

const m = {} as EntityManager;
const customer = {
  id: 'g1',
  code: 'KHG-0001',
  name: 'An',
  phone: '84909123456',
};
const makeResolver = () => ({
  resolve: jest.fn().mockResolvedValue(customer),
  linkCase: jest.fn().mockResolvedValue(undefined),
});
const header = (over: Partial<VehicleReceptionGarage> = {}) =>
  ({
    customerId: null,
    customerCode: null,
    customerName: 'Anh An',
    customerPhone: '84909123456',
    caseId: null,
    ...over,
  }) as VehicleReceptionGarage;

describe('syncReceptionCustomer', () => {
  it('phiếu mới: tìm/tạo khách theo SĐT, lấy mã và SĐT theo khách, giữ tên trên phiếu', async () => {
    const resolver = makeResolver();
    const h = header();
    const link = await syncReceptionCustomer(
      m,
      resolver as never,
      h,
      { customerPhone: h.customerPhone },
      null,
      'u1',
    );

    expect(resolver.resolve).toHaveBeenCalledWith(m, {
      phone: '84909123456',
      name: 'Anh An',
      actorId: 'u1',
      expectedId: undefined,
    });
    expect(h).toMatchObject({
      customerId: 'g1',
      customerCode: 'KHG-0001',
      customerName: 'Anh An',
    });
    expect(link).toBe(false);
  });

  it('có RO thì báo cần nối khách sau khi lưu', async () => {
    const h = header({ caseId: 'case-1' });
    await expect(
      syncReceptionCustomer(
        m,
        makeResolver() as never,
        h,
        { caseId: 'case-1' },
        null,
      ),
    ).resolves.toBe(true);
  });

  it('sửa tên khi đã có khách và không đổi SĐT thì không tra lại khách', async () => {
    const resolver = makeResolver();
    const h = header({ customerId: 'g1', customerName: 'Tên mới' });
    const before = snapshotCustomer(h);
    const link = await syncReceptionCustomer(
      m,
      resolver as never,
      h,
      {},
      before,
    );

    expect(resolver.resolve).not.toHaveBeenCalled();
    expect(link).toBe(false);
  });

  it('đổi SĐT thì tra lại khách', async () => {
    const resolver = makeResolver();
    const before = snapshotCustomer(
      header({ customerId: 'g0', customerPhone: '84900000000' }),
    );
    const h = header({ customerId: 'g0' });
    await syncReceptionCustomer(
      m,
      resolver as never,
      h,
      { customerPhone: '84909123456' },
      before,
    );

    expect(resolver.resolve).toHaveBeenCalled();
    expect(h.customerId).toBe('g1');
  });

  it('xóa trống SĐT thì 400', async () => {
    await expect(
      syncReceptionCustomer(
        m,
        makeResolver() as never,
        header(),
        { customerPhone: '' },
        null,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('linkReceptionCase gửi khách của phiếu đã lưu sang RO', async () => {
    const resolver = makeResolver();
    await linkReceptionCase(
      m,
      resolver as never,
      header({ caseId: 'case-1', customerId: 'g1', customerCode: 'KHG-0001' }),
    );
    expect(resolver.linkCase).toHaveBeenCalledWith(m, 'case-1', {
      id: 'g1',
      code: 'KHG-0001',
      name: 'Anh An',
      phone: '84909123456',
    });
  });
});

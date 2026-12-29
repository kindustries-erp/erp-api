import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';

import { GarageCustomer } from '../entities/garage-customer.entity';
import { GarageCustomerType } from '../enums/garage-customer-type.enum';
import {
  GarageCustomerCommandService,
  assertBirthDateNotFuture,
  clearOtherTypeFields,
} from './garage-customer-command.service';

const makeService = (opts: {
  findOne?: Array<Partial<GarageCustomer> | null>;
  saveError?: Error & { code?: string };
}) => {
  const findOne = jest.fn();
  (opts.findOne ?? []).forEach((v) => findOne.mockResolvedValueOnce(v));
  const save = jest.fn((_t: unknown, e: GarageCustomer) =>
    opts.saveError ? Promise.reject(opts.saveError) : Promise.resolve(e),
  );
  const m = {
    findOne,
    save,
    create: jest.fn((_t: unknown, v: object) => v),
    query: jest.fn(() => Promise.resolve([{ seq: 2 }])),
  } as unknown as EntityManager;
  const ds = {
    transaction: (fn: (m: EntityManager) => unknown) => fn(m),
  } as unknown as DataSource;
  return { service: new GarageCustomerCommandService(ds), save, findOne };
};

// Nối danh mục đối tác gốc có spec riêng (helpers/garage-customer-partner.spec.ts); ở đây chỉ cần biết nó được gọi.
jest.mock('../helpers/garage-customer-partner', () => ({
  GARAGE_SCOPE_GROUP: 'GARAGE',
  ensurePartnerForGarageCustomer: jest.fn((_m: unknown, customer: unknown) =>
    Promise.resolve(customer),
  ),
}));

describe('GarageCustomerCommandService', () => {
  it('create sinh mã KHG kế tiếp và tên bỏ dấu', async () => {
    const { service } = makeService({ findOne: [null] });
    const saved = await service.create(
      { name: 'Đức', phone: '84912345678' },
      'u1',
    );

    expect(saved).toMatchObject({
      code: 'KHG-0003',
      name: 'Đức',
      nameSearch: 'duc',
      phone: '84912345678',
      createdBy: 'u1',
    });
  });

  it('create không có SĐT thì lưu phone null, không kiểm trùng SĐT', async () => {
    const { service, findOne } = makeService({});
    const saved = await service.create({ name: 'Bảo hiểm PVI' });

    expect(saved).toMatchObject({ name: 'Bảo hiểm PVI', phone: null });
    expect(findOne).not.toHaveBeenCalled();
  });

  it('update bổ sung SĐT cho khách chưa có thì kiểm trùng; xóa SĐT thì để null', async () => {
    const { service, findOne } = makeService({
      findOne: [{ id: 'g1', phone: null }, null],
    });
    const saved = await service.update('g1', { phone: '84912345678' });
    expect(saved.phone).toBe('84912345678');
    expect(findOne).toHaveBeenCalledTimes(2);

    const cleared = makeService({
      findOne: [{ id: 'g1', phone: '84912345678' }],
    });
    const out = await cleared.service.update('g1', { phone: null });
    expect(out.phone).toBeNull();
    expect(cleared.findOne).toHaveBeenCalledTimes(1);
  });

  it('create với SĐT đã có khách thì 409 kèm mã khách', async () => {
    const { service } = makeService({
      findOne: [{ code: 'KHG-0001', name: 'An' }],
    });
    await expect(
      service.create({ name: 'B', phone: '84912345678' }),
    ).rejects.toThrow('KHG-0001');
  });

  it('lỗi unique 23505 lúc lưu đổi thành 409', async () => {
    const { service } = makeService({
      findOne: [null],
      saveError: Object.assign(new Error('dup'), { code: '23505' }),
    });
    await expect(
      service.create({ name: 'B', phone: '84912345678' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('update đổi SĐT thì kiểm trùng, đổi tên thì tính lại tên bỏ dấu', async () => {
    const current = {
      id: 'c1',
      phone: '84900000000',
      name: 'A',
      nameSearch: 'a',
    };
    const { service, findOne } = makeService({ findOne: [current, null] });
    const saved = await service.update(
      'c1',
      { name: 'Ánh', phone: '84912345678' },
      'u2',
    );

    expect(findOne).toHaveBeenCalledTimes(2);
    expect(saved).toMatchObject({
      phone: '84912345678',
      nameSearch: 'anh',
      updatedBy: 'u2',
    });
  });

  it('softDelete đặt isDeleted', async () => {
    const current = { id: 'c1', isDeleted: false };
    const { service, save } = makeService({ findOne: [current] });
    await service.softDelete('c1');

    expect(save.mock.calls[0][1]).toMatchObject({ isDeleted: true });
  });

  it('create lưu ngày sinh, chuỗi rỗng thành null', async () => {
    const { service } = makeService({ findOne: [null] });
    const saved = await service.create(
      {
        name: 'An',
        phone: '84912345678',
        birthDate: '1990-05-21',
        address: '',
      },
      'u1',
    );

    expect(saved).toMatchObject({
      birthDate: '1990-05-21',
      address: null,
    });
  });

  it('create từ chối ngày sinh sau hôm nay', async () => {
    const { service } = makeService({ findOne: [null] });
    await expect(
      service.create(
        { name: 'An', phone: '84912345678', birthDate: '2999-01-01' },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('assertBirthDateNotFuture cho phép hôm nay, null và rỗng', () => {
    expect(() =>
      assertBirthDateNotFuture('2026-12-05', '2026-12-05'),
    ).not.toThrow();
    expect(() => assertBirthDateNotFuture(null, '2026-12-05')).not.toThrow();
    expect(() =>
      assertBirthDateNotFuture(undefined, '2026-12-05'),
    ).not.toThrow();
    expect(() => assertBirthDateNotFuture('2026-12-06', '2026-12-05')).toThrow(
      BadRequestException,
    );
  });

  it('create mặc định khách cá nhân, lưu cả CCCD và MST', async () => {
    // Lần lượt kiểm trùng SĐT, CCCD, MST.
    const { service } = makeService({ findOne: [null, null, null] });
    const saved = await service.create({
      name: 'An',
      phone: '84912345678',
      identityNumber: '001090012345',
      taxCode: '0312345678',
    });

    expect(saved).toMatchObject({
      customerType: GarageCustomerType.INDIVIDUAL,
      identityNumber: '001090012345',
      taxCode: '0312345678',
    });
  });

  it('create khách cá nhân với MST đã có khách thì 409', async () => {
    const { service } = makeService({
      findOne: [null, { code: 'KHG-0009', name: 'Công ty A' }],
    });
    await expect(
      service.create({
        name: 'An',
        phone: '84912345678',
        taxCode: '0312345678',
      }),
    ).rejects.toThrow('Mã số thuế đã thuộc khách KHG-0009 - Công ty A');
  });

  it('update khách cá nhân không gửi MST thì giữ MST đang có', async () => {
    const current = {
      id: 'c1',
      phone: '84900000000',
      customerType: GarageCustomerType.INDIVIDUAL,
      taxCode: '0312345678',
    };
    const { service } = makeService({ findOne: [current] });
    const saved = await service.update('c1', { address: '12 Lê Lợi' });
    expect(saved).toMatchObject({
      address: '12 Lê Lợi',
      taxCode: '0312345678',
    });
  });

  it('create khách công ty giữ MST, bỏ CCCD và ngày sinh', async () => {
    const { service } = makeService({ findOne: [null, null] });
    const saved = await service.create({
      name: 'Công ty A',
      phone: '84912345678',
      customerType: GarageCustomerType.COMPANY,
      taxCode: '0312345678-001',
      identityNumber: '001090012345',
      birthDate: '1990-05-21',
    });

    expect(saved).toMatchObject({
      customerType: GarageCustomerType.COMPANY,
      taxCode: '0312345678-001',
      identityNumber: null,
      birthDate: null,
    });
  });

  it.each([
    GarageCustomerType.INSURER,
    GarageCustomerType.SUPPLIER,
    GarageCustomerType.INTERNAL,
    GarageCustomerType.OUTSOURCE,
  ])('create loại tổ chức %s giữ MST, bỏ CCCD và ngày sinh', async (type) => {
    const { service } = makeService({ findOne: [null, null] });
    const saved = await service.create({
      name: 'Đối tác A',
      phone: '84912345678',
      customerType: type,
      taxCode: '0301458065-011',
      identityNumber: '001090012345',
      birthDate: '1990-05-21',
    });

    expect(saved).toMatchObject({
      customerType: type,
      taxCode: '0301458065-011',
      identityNumber: null,
      birthDate: null,
    });
  });

  it('create với CCCD đã có khách thì 409 kèm mã khách', async () => {
    const { service } = makeService({
      findOne: [null, { code: 'KHG-0007', name: 'Bình' }],
    });
    await expect(
      service.create({
        name: 'An',
        phone: '84912345678',
        identityNumber: '001090012345',
      }),
    ).rejects.toThrow('CCCD đã thuộc khách KHG-0007');
  });

  it('create với MST đã có khách thì 409', async () => {
    const { service } = makeService({
      findOne: [null, { code: 'KHG-0008', name: 'Công ty B' }],
    });
    await expect(
      service.create({
        name: 'Công ty A',
        phone: '84912345678',
        customerType: GarageCustomerType.COMPANY,
        taxCode: '0312345678',
      }),
    ).rejects.toThrow('Mã số thuế đã thuộc khách KHG-0008');
  });

  it('update đổi sang công ty thì xóa CCCD và ngày sinh, kiểm trùng MST trừ chính khách', async () => {
    const current = {
      id: 'c1',
      phone: '84900000000',
      customerType: GarageCustomerType.INDIVIDUAL,
      identityNumber: '001090012345',
      birthDate: '1990-05-21',
    };
    const { service, findOne } = makeService({ findOne: [current, null] });
    const saved = await service.update('c1', {
      customerType: GarageCustomerType.COMPANY,
      taxCode: '0312345678',
    });

    expect(findOne).toHaveBeenCalledTimes(2);
    expect(saved).toMatchObject({
      customerType: GarageCustomerType.COMPANY,
      taxCode: '0312345678',
      identityNumber: null,
      birthDate: null,
    });
  });

  it('lỗi 23505 của index MST đổi thành 409 đúng thông báo', async () => {
    const { service } = makeService({
      findOne: [null, null],
      saveError: Object.assign(new Error('dup'), {
        code: '23505',
        constraint: 'UQ_garage_customers_tax_code',
      }),
    });
    await expect(
      service.create({
        name: 'Công ty A',
        phone: '84912345678',
        customerType: GarageCustomerType.COMPANY,
        taxCode: '0312345678',
      }),
    ).rejects.toThrow('Mã số thuế đã thuộc khách khác');
  });

  it('clearOtherTypeFields: loại tổ chức xóa CCCD và ngày sinh, cá nhân giữ MST', () => {
    const fields = { taxCode: '0312345678', email: 'a@b.vn' };
    expect(
      clearOtherTypeFields({ ...fields }, GarageCustomerType.INDIVIDUAL),
    ).toEqual(fields);
    expect(
      clearOtherTypeFields({ ...fields }, GarageCustomerType.COMPANY),
    ).toEqual({ ...fields, identityNumber: null, birthDate: null });
  });
});

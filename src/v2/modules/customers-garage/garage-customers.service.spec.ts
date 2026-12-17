import { GarageCustomer } from './entities/garage-customer.entity';
import { GarageCustomersService } from './garage-customers.service';

const row = {
  id: 'g1',
  code: 'KHG-0001',
  name: 'An',
  nameSearch: 'an',
  phone: '84912345678',
  email: null,
  address: null,
  birthDate: null,
  taxCode: null,
  notes: null,
  isDeleted: false,
  createdBy: 'u1',
  createdAt: new Date('2026-12-05T00:00:00Z'),
  updatedAt: new Date('2026-12-05T00:00:00Z'),
} as unknown as GarageCustomer;

const make = () => {
  const query = {
    findAll: jest
      .fn()
      .mockResolvedValue({ items: [row], total: 1, page: 1, pageSize: 20 }),
    suggest: jest.fn().mockResolvedValue([row]),
    lookup: jest.fn().mockResolvedValue(null),
    findOne: jest.fn().mockResolvedValue(row),
  };
  const command = { create: jest.fn().mockResolvedValue(row) };
  const vehicles = { findByCustomer: jest.fn().mockResolvedValue([]) };
  const service = new GarageCustomersService(
    query as never,
    command as never,
    vehicles as never,
  );
  return { service, query, vehicles };
};

describe('GarageCustomersService', () => {
  it('danh sách trả items + pagination, không lộ field nội bộ', async () => {
    const { service } = make();
    const out = await service.findAll({} as never);

    expect(out.items[0]).toMatchObject({
      id: 'g1',
      code: 'KHG-0001',
      phone: '84912345678',
    });
    expect(out.items[0]).not.toHaveProperty('nameSearch');
    expect(out.items[0]).not.toHaveProperty('isDeleted');
  });

  it('suggest/lookup bọc trong data; lookup không thấy trả data null', async () => {
    const { service } = make();
    await expect(service.suggest('0912')).resolves.toMatchObject({
      data: [{ id: 'g1' }],
    });
    await expect(service.lookup('84912345678')).resolves.toEqual({
      data: null,
    });
  });

  it('xe của khách: kiểm khách tồn tại trước', async () => {
    const { service, query, vehicles } = make();
    await service.findVehicles('g1');
    expect(query.findOne).toHaveBeenCalledWith('g1');
    expect(vehicles.findByCustomer).toHaveBeenCalledWith('g1');
  });
});

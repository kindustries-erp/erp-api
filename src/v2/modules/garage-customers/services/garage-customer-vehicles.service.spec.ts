import { DataSource } from 'typeorm';

import { GarageCustomerVehiclesService } from './garage-customer-vehicles.service';

describe('GarageCustomerVehiclesService', () => {
  it('gom biển số từ cả phiếu tiếp nhận và phiếu dịch vụ của khách, bỏ phiếu đã xóa', async () => {
    const rows = [
      { licensePlate: '51H-12345', receptionCount: 1, caseCount: 2 },
    ];
    const query = jest.fn().mockResolvedValue(rows);
    const service = new GarageCustomerVehiclesService({
      query,
    } as unknown as DataSource);

    await expect(service.findByCustomer('g1')).resolves.toBe(rows);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params).toEqual(['g1']);
    expect(sql).toContain('FROM vehicle_receptions_garage r');
    expect(sql).toContain('FROM cases_garage c');
    expect(sql).toContain('r.is_deleted = false');
    expect(sql).toContain('c.external_deleted_at IS NULL');
  });
});

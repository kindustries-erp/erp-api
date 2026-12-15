import { toCreateCaseFromReception } from './reception-to-case.mapper';

const base = {
  id: 'r1',
  receptionNo: 'TN-2612-0001',
  customerId: 'c1',
  customerCode: 'KHG-0001',
  customerName: ' Nguyễn Văn An ',
  customerPhone: '84912345678',
  licensePlate: '51A-12345',
  vehicleBrandName: 'VinFast',
  vehicleModelName: 'VF8',
  odometerKm: 12000,
  fuelLevel: 2,
  customerRequest: 'Bảo dưỡng 12.000 km',
  receivedAt: new Date('2026-12-05T02:00:00.000Z'),
};

describe('toCreateCaseFromReception', () => {
  it('chép khách, xe, yêu cầu, ngày nhận và lưu km/nhiên liệu vào extraData', () => {
    expect(toCreateCaseFromReception(base)).toEqual({
      licensePlate: '51A-12345',
      vehicleBrandName: 'VinFast',
      vehicleModelName: 'VF8',
      customerId: 'c1',
      customerCode: 'KHG-0001',
      customerName: 'Nguyễn Văn An',
      customerPhone: '84912345678',
      requestDescription: 'Bảo dưỡng 12.000 km',
      receivedAt: '2026-12-05T02:00:00.000Z',
      extraData: {
        reception: {
          id: 'r1',
          receptionNo: 'TN-2612-0001',
          odometerKm: 12000,
          fuelLevel: 2,
        },
      },
    });
  });

  it('phiếu nháp (chưa nhận xe) và trường trống thì bỏ field, không gửi chuỗi rỗng', () => {
    const dto = toCreateCaseFromReception({
      ...base,
      customerId: null,
      vehicleBrandName: '  ',
      vehicleModelName: null,
      customerRequest: null,
      receivedAt: null,
      odometerKm: null,
      fuelLevel: null,
    });

    expect(dto).not.toHaveProperty('customerId');
    expect(dto).not.toHaveProperty('vehicleBrandName');
    expect(dto).not.toHaveProperty('vehicleModelName');
    expect(dto).not.toHaveProperty('requestDescription');
    expect(dto).not.toHaveProperty('receivedAt');
    expect(dto.extraData).toEqual({
      reception: {
        id: 'r1',
        receptionNo: 'TN-2612-0001',
        odometerKm: null,
        fuelLevel: null,
      },
    });
  });
});

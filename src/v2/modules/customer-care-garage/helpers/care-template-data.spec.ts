import {
  buildTemplateData,
  type CareTemplateContext,
  sampleTemplateContext,
  validateTemplateParamMap,
  vehicleNameOf,
} from './care-template-data';

const ctx: CareTemplateContext = {
  customerName: ' Anh Nam ',
  licensePlate: '51A-123.45',
  caseCode: 'RO-001',
  // 23:30 ngày 4/12 giờ UTC = 06:30 ngày 5/12 giờ VN
  deliveredAt: new Date('2026-12-04T23:30:00Z'),
  vehicleName: 'Toyota Vios',
  receptionNo: 'TN-20261207-005',
  receivedAt: new Date('2026-12-07T04:15:00Z'),
  advisorName: null,
};

describe('validateTemplateParamMap', () => {
  it('map hợp lệ trả null', () => {
    expect(
      validateTemplateParamMap({
        customer_name: 'customerName',
        plate: 'licensePlate',
      }),
    ).toBeNull();
  });

  it('tên tham số sai, nguồn không có trong danh sách, hoặc quá 20 tham số: báo lỗi', () => {
    expect(validateTemplateParamMap({ 'bad key': 'customerName' })).toMatch(
      /không hợp lệ/,
    );
    expect(validateTemplateParamMap({ x: 'phone' })).toMatch(
      /phải là một trong/,
    );
    expect(validateTemplateParamMap({ x: 1 })).toMatch(/phải là một trong/);
    const many = Object.fromEntries(
      Array.from({ length: 21 }, (_, i) => [`p${i}`, 'customerName']),
    );
    expect(validateTemplateParamMap(many)).toMatch(/Tối đa 20/);
  });
});

describe('buildTemplateData', () => {
  it('lấy giá trị theo nguồn, cắt khoảng trắng, ngày theo giờ VN', () => {
    expect(
      buildTemplateData(
        {
          customer_name: 'customerName',
          plate: 'licensePlate',
          ro: 'caseCode',
          date: 'deliveredDate',
          car: 'vehicleName',
          reception: 'receptionNo',
        },
        ctx,
      ),
    ).toEqual({
      customer_name: 'Anh Nam',
      plate: '51A-123.45',
      ro: 'RO-001',
      date: '05/12/2026',
      car: 'Toyota Vios',
      reception: 'TN-20261207-005',
    });
  });

  it('thiếu dữ liệu: chuỗi rỗng, không bỏ khóa (Zalo cần đủ tham số)', () => {
    expect(
      buildTemplateData(
        { advisor: 'advisorName', branch: 'branchName' },
        { ...ctx, deliveredAt: null },
      ),
    ).toEqual({ advisor: '', branch: '' });
  });

  it('dữ liệu mẫu cho gửi thử điền đủ mọi nguồn', () => {
    const now = new Date('2026-12-07T03:00:00Z');
    const map = {
      a: 'customerName',
      b: 'licensePlate',
      c: 'caseCode',
      d: 'deliveredDate',
      e: 'vehicleName',
      f: 'receptionNo',
      g: 'receivedAt',
      h: 'advisorName',
      i: 'branchName',
    };
    const data = buildTemplateData(map, sampleTemplateContext(now));
    expect(Object.values(data).every((v) => v.length > 0)).toBe(true);
  });
});

describe('vehicleNameOf', () => {
  it('ghép hãng và dòng xe, bỏ phần trống', () => {
    expect(vehicleNameOf(' Toyota ', 'Vios')).toBe('Toyota Vios');
    expect(vehicleNameOf(null, ' ')).toBeNull();
  });
});

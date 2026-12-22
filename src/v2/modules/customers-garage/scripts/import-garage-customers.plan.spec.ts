import { GarageCustomerType } from '../enums/garage-customer-type.enum';
import {
  customerTypeOf,
  type ExistingCustomerKeys,
  type KgaraPartnerRow,
  planGarageCustomerImport,
} from './import-garage-customers.plan';

const row = (over: Partial<KgaraPartnerRow> = {}): KgaraPartnerRow => ({
  code: 'GR-001',
  name: 'Nguyễn Văn A',
  phone: '0912345678',
  address: '',
  group: '',
  email: '',
  identityNumber: '',
  taxCode: '',
  ...over,
});
const none = (): ExistingCustomerKeys => ({
  codes: new Set(),
  phones: new Set(),
  taxCodes: new Set(),
});

describe('customerTypeOf', () => {
  it.each([
    ['Khách lẻ', GarageCustomerType.INDIVIDUAL],
    ['Khách Công ty', GarageCustomerType.COMPANY],
    ['Bảo hiểm', GarageCustomerType.INSURER],
    ['NCC', GarageCustomerType.SUPPLIER],
    ['Nội bộ', GarageCustomerType.INTERNAL],
    ['Gia Công Ngoài', GarageCustomerType.OUTSOURCE],
  ])('nhóm "%s" → %s', (group, type) => {
    expect(customerTypeOf(row({ group }))).toBe(type);
  });

  it('không ghi nhóm: theo tiền tố mã, rồi theo MST', () => {
    expect(customerTypeOf(row({ code: 'BH-DBV-VIET' }))).toBe(
      GarageCustomerType.INSURER,
    );
    expect(customerTypeOf(row({ code: 'NCC-01' }))).toBe(
      GarageCustomerType.SUPPLIER,
    );
    expect(customerTypeOf(row({ taxCode: '0313203167' }))).toBe(
      GarageCustomerType.COMPANY,
    );
    expect(customerTypeOf(row())).toBe(GarageCustomerType.INDIVIDUAL);
  });
});

describe('planGarageCustomerImport', () => {
  it('MST bỏ ký tự ẩn và khoảng trắng; chữ thuần thì để trống không cảnh báo', () => {
    const plan = planGarageCustomerImport(
      [
        row({
          code: 'N1',
          group: 'NCC',
          phone: '0900000001',
          taxCode: '\u202d3703161694\u202c',
        }),
        row({
          code: 'N2',
          group: 'NCC',
          phone: '0900000002',
          taxCode: 'Trương Minh',
        }),
      ],
      none(),
    );
    expect(plan.inserts.map((i) => [i.code, i.taxCode])).toEqual([
      ['N1', '3703161694'],
      ['N2', null],
    ]);
    expect(plan.warnings).toEqual([]);
  });

  it('chuẩn hóa SĐT, tên bỏ dấu, giữ mã file, ghi nguồn import và nhóm', () => {
    const plan = planGarageCustomerImport(
      [row({ phone: '093 851 6868', group: 'Khách lẻ', address: ' Q1 ' })],
      none(),
    );
    expect(plan.inserts).toEqual([
      expect.objectContaining({
        code: 'GR-001',
        phone: '84938516868',
        nameSearch: 'nguyen van a',
        address: 'Q1',
        customerType: GarageCustomerType.INDIVIDUAL,
        extraData: {
          importSource: 'kgara-partners-file',
          kgaraGroup: 'Khách lẻ',
        },
      }),
    ]);
    expect(plan.skipped).toHaveLength(0);
  });

  it('SĐT trống hoặc sai định dạng vẫn thêm với phone null, giữ SĐT gốc trong rawPhone', () => {
    const plan = planGarageCustomerImport(
      [
        row({ code: 'A', phone: '' }),
        row({ code: 'B', phone: '-Chưa cập nhật' }),
        row({ code: 'C', phone: '09390215244' }),
        row({ code: 'D', phone: '036295795' }),
      ],
      none(),
    );
    expect(plan.skipped).toHaveLength(0);
    expect(plan.withoutPhone).toBe(4);
    expect(
      plan.inserts.map((i) => [i.code, i.phone, i.extraData.rawPhone]),
    ).toEqual([
      ['A', null, undefined],
      ['B', null, '-Chưa cập nhật'],
      ['C', null, '09390215244'],
      ['D', null, '036295795'],
    ]);
    expect(plan.inserts[0].extraData).not.toHaveProperty('rawPhone');
  });

  it('nhiều khách không có SĐT không bị tính là trùng SĐT', () => {
    const plan = planGarageCustomerImport(
      [row({ code: 'A', phone: '' }), row({ code: 'B', phone: '' })],
      none(),
    );
    expect(plan.inserts.map((i) => i.code)).toEqual(['A', 'B']);
  });

  it('bỏ qua trùng mã/SĐT/MST với khách đã có và trong file', () => {
    const existing = none();
    existing.codes.add('GR-OLD');
    existing.phones.add('84900000001');
    existing.taxCodes.add('0100000001');
    const plan = planGarageCustomerImport(
      [
        row({ code: 'GR-OLD', phone: '0900000009' }),
        row({ code: 'X1', phone: '0900000001' }),
        row({ code: 'X2', phone: '0900000002', taxCode: '0100000001' }),
        row({ code: 'X3', phone: '0900000003' }),
        row({ code: 'X3', phone: '0900000004' }),
        row({ code: 'X5', phone: '0900000003' }),
      ],
      existing,
    );
    expect(plan.inserts.map((i) => i.code)).toEqual(['X3']);
    expect(plan.skipped.map((s) => [s.code, s.reason])).toEqual([
      ['GR-OLD', 'TRÙNG_MÃ_DB'],
      ['X1', 'TRÙNG_SĐT_DB'],
      ['X2', 'TRÙNG_MST_DB'],
      ['X3', 'TRÙNG_MÃ_TRONG_FILE'],
      ['X5', 'TRÙNG_SĐT_TRONG_FILE'],
    ]);
  });

  it('loại tổ chức giữ MST hợp lệ; cá nhân bỏ MST; MST sai định dạng để trống kèm cảnh báo', () => {
    const plan = planGarageCustomerImport(
      [
        row({
          code: 'BH1',
          group: 'Bảo hiểm',
          phone: '0900000001',
          taxCode: '0301458065-011',
        }),
        row({
          code: 'L1',
          group: 'Khách lẻ',
          phone: '0900000002',
          taxCode: '0313203167',
        }),
        row({
          code: 'N1',
          group: 'NCC',
          phone: '0900000003',
          taxCode: '12345',
        }),
      ],
      none(),
    );
    expect(plan.inserts.map((i) => [i.code, i.taxCode])).toEqual([
      ['BH1', '0301458065-011'],
      ['L1', null],
      ['N1', null],
    ]);
    expect(plan.warnings).toEqual(['N1: MST "12345" sai định dạng, để trống']);
  });
});

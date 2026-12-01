import { EmployeeManagement } from '../entities/employee-management.entity';
import {
  toEmployeeManagementEntityFields,
  toEmployeeManagementResponse,
} from './employee-management.mapper';

const entity = (over: Partial<EmployeeManagement> = {}): EmployeeManagement =>
  ({
    id: 'e1',
    extraData: {},
    employeeCode: 'NV-001',
    fullName: 'Nguyễn Văn A',
    email: null,
    phone: null,
    status: 'ACTIVE',
    userId: null,
    address: null,
    notes: null,
    birthDate: null,
    startDate: null,
    leaveDate: null,
    jobTitle: null,
    department: null,
    branchIds: [],
    nationalId: '001234567890',
    isDeleted: false,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-02'),
    ...over,
  }) as EmployeeManagement;

describe('employee-management.mapper', () => {
  it('response che CCCD, không lộ nationalId/userId, null thành undefined', () => {
    const res = toEmployeeManagementResponse(entity());
    expect(res.nationalIdMasked).toBe('********7890');
    expect(res).not.toHaveProperty('nationalId');
    expect(res).not.toHaveProperty('userId');
    expect(res.email).toBeUndefined();
    expect(res.branchIds).toEqual([]);
    expect(res.branches).toEqual([]);
    expect(res.linkedUser).toBeNull();
  });

  it('response có extraData là object kể cả khi entity thiếu', () => {
    const res = toEmployeeManagementResponse(
      entity({ extraData: undefined as never }),
    );
    expect(res.extraData).toEqual({});
  });

  it('response kèm các chi nhánh (theo thứ tự, bỏ chi nhánh đã xóa) và tài khoản liên kết', () => {
    const res = toEmployeeManagementResponse(
      entity({ branchIds: ['b2', 'gone', 'b1'] }),
      { id: 'u1', email: 'a@x.vn' },
      new Map([
        ['b1', { id: 'b1', code: 'CN1', name: 'Chi nhánh 1' }],
        ['b2', { id: 'b2', code: 'CN2', name: 'Chi nhánh 2' }],
      ]),
    );
    expect(res.branchIds).toEqual(['b2', 'gone', 'b1']);
    expect(res.branches).toEqual([
      { id: 'b2', code: 'CN2', name: 'Chi nhánh 2' },
      { id: 'b1', code: 'CN1', name: 'Chi nhánh 1' },
    ]);
    expect(res.linkedUser).toEqual({ id: 'u1', email: 'a@x.vn' });
  });

  it('response kèm nhãn phòng ban, hình thức; mã lạ (dữ liệu cũ) giữ nguyên làm nhãn', () => {
    const res = toEmployeeManagementResponse(
      entity({ department: 'SERVICE', employmentType: 'APPRENTICE' }),
    );
    expect(res).toMatchObject({
      department: 'SERVICE',
      departmentLabel: 'Dịch vụ',
      employmentType: 'APPRENTICE',
      employmentTypeLabel: 'Học việc',
    });
    const old = toEmployeeManagementResponse(entity({ department: 'Xưởng' }));
    expect(old.departmentLabel).toBe('Xưởng');
    expect(old.employmentTypeLabel).toBeUndefined();
  });

  it('entity fields ghi employmentType, null để xóa', () => {
    expect(
      toEmployeeManagementEntityFields({
        department: 'IT',
        employmentType: null,
      }),
    ).toEqual({ department: 'IT', employmentType: null });
  });

  it('entity fields đổi ISO thành Date, bỏ key undefined, không nhận userId', () => {
    const fields = toEmployeeManagementEntityFields({
      fullName: 'B',
      birthDate: '1990-04-30T17:00:00.000Z',
      userId: 'hack',
    } as never);
    expect(fields).toEqual({
      fullName: 'B',
      birthDate: new Date('1990-04-30T17:00:00.000Z'),
    });
  });
});

describe('tài khoản ngân hàng trong response và fields', () => {
  it('response kèm ngân hàng đã nạp và tài khoản; không có thì bank = null', () => {
    const bank = {
      id: 'bk',
      code: 'VCB',
      shortName: 'Vietcombank',
      name: 'NH Ngoại thương',
      bin: '970436',
      logoUrl: null,
    };
    const res = toEmployeeManagementResponse(
      entity({
        bankId: 'bk',
        bankAccountNumber: '0071000123456',
        bankAccountName: 'NGUYEN VAN A',
        bankBranch: 'Sở giao dịch',
      }),
      null,
      new Map(),
      new Map([['bk', bank]]),
    );
    expect(res).toMatchObject({
      bankId: 'bk',
      bank,
      bankAccountNumber: '0071000123456',
      bankAccountName: 'NGUYEN VAN A',
      bankBranch: 'Sở giao dịch',
    });
    expect(toEmployeeManagementResponse(entity()).bank).toBeNull();
  });

  it('fields chuẩn hóa số và tên chủ tài khoản, null xóa giá trị', () => {
    expect(
      toEmployeeManagementEntityFields({
        bankId: 'bk',
        bankAccountNumber: '0071 000',
        bankAccountName: 'trần thị bé',
        bankBranch: null,
      }),
    ).toEqual({
      bankId: 'bk',
      bankAccountNumber: '0071000',
      bankAccountName: 'TRAN THI BE',
      bankBranch: null,
    });
  });
});

describe('toEmployeeManagementEntityFields với null', () => {
  it('null xóa giá trị ở cột nullable (ngày, CCCD) thay vì thành 1970; branchIds [] xóa hết chi nhánh', () => {
    const fields = toEmployeeManagementEntityFields({
      birthDate: null,
      nationalId: null,
      branchIds: [],
      email: null,
    });
    expect(fields).toEqual({
      birthDate: null,
      nationalId: null,
      branchIds: [],
      email: null,
    });
  });

  it('null ở cột bắt buộc (họ tên, trạng thái) bị bỏ qua', () => {
    const fields = toEmployeeManagementEntityFields({
      fullName: null as never,
      status: null as never,
    });
    expect(fields).toEqual({});
  });

  it('không ghi mã nhân viên dù client cố gửi (mã do hệ thống cấp, không sửa được)', () => {
    const fields = toEmployeeManagementEntityFields({
      fullName: 'A',
      employeeCode: 'NV-999',
    } as never);
    expect(fields).not.toHaveProperty('employeeCode');
  });
});

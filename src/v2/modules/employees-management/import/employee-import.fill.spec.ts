import { EmployeeManagement } from '../entities/employee-management.entity';
import { fillEmptyEmployeeFields } from './employee-import.fill';

const NOW = new Date('2026-12-01T00:00:00Z');

function employee(over: Partial<EmployeeManagement> = {}): EmployeeManagement {
  return {
    id: 'e1',
    employeeCode: 'NV-001',
    fullName: 'Tên DB',
    status: 'ACTIVE',
    jobTitle: null,
    phone: '0900000000',
    email: null,
    birthDate: null,
    startDate: null,
    leaveDate: null,
    department: null,
    employmentType: 'PROBATION',
    branchIds: [],
    bankId: null,
    bankAccountNumber: null,
    bankAccountName: null,
    bankBranch: null,
    extraData: { gender: 'Nữ' },
    ...over,
  } as EmployeeManagement;
}

describe('fillEmptyEmployeeFields', () => {
  it('giữ giá trị DB, chỉ điền ô trống', () => {
    const e = employee();
    const changed = fillEmptyEmployeeFields(
      e,
      {
        fullName: 'Tên file',
        phone: '0911111111',
        jobTitle: 'KTV',
        department: 'SERVICE',
        employmentType: 'OFFICIAL',
      },
      {},
      NOW,
    );
    expect(changed).toBe(true);
    expect(e).toMatchObject({
      fullName: 'Tên DB',
      phone: '0900000000',
      employmentType: 'PROBATION',
      jobTitle: 'KTV',
      department: 'SERVICE',
    });
  });

  it('không có ô trống nào để điền → false, không đổi gì', () => {
    const e = employee({ jobTitle: 'Cũ' });
    const before = { ...e };
    expect(
      fillEmptyEmployeeFields(e, { jobTitle: 'Mới' }, { gender: 'Nam' }, NOW),
    ).toBe(false);
    expect(e).toEqual(before);
  });

  it('không đổi trạng thái; ngày nghỉ chỉ điền khi đang INACTIVE', () => {
    const active = employee();
    fillEmptyEmployeeFields(
      active,
      { status: 'INACTIVE', leaveDate: new Date('2026-05-01') },
      {},
      NOW,
    );
    expect(active.status).toBe('ACTIVE');
    expect(active.leaveDate).toBeNull();

    const inactive = employee({ status: 'INACTIVE' });
    fillEmptyEmployeeFields(
      inactive,
      { status: 'ACTIVE', leaveDate: new Date('2026-05-01') },
      {},
      NOW,
    );
    expect(inactive.status).toBe('INACTIVE');
    expect(inactive.leaveDate).toEqual(new Date('2026-05-01'));
  });

  it('chi nhánh chỉ điền khi DB chưa có chi nhánh nào', () => {
    const withBranch = employee({ branchIds: ['b-dt'] });
    fillEmptyEmployeeFields(withBranch, { branchIds: ['b-lvl'] }, {}, NOW);
    expect(withBranch.branchIds).toEqual(['b-dt']);

    const noBranch = employee();
    fillEmptyEmployeeFields(noBranch, { branchIds: ['b-lvl'] }, {}, NOW);
    expect(noBranch.branchIds).toEqual(['b-lvl']);
  });

  it('tài khoản ngân hàng: điền cả nhóm khi DB chưa có, giữ nguyên khi đã có', () => {
    const bank = {
      bankId: 'bank-vcb',
      bankAccountNumber: '0123456789',
      bankAccountName: 'NGUYEN VAN A',
    };
    const empty = employee();
    fillEmptyEmployeeFields(empty, bank, {}, NOW);
    expect(empty).toMatchObject(bank);

    const has = employee({ bankId: 'bank-acb', bankAccountNumber: '999' });
    fillEmptyEmployeeFields(has, bank, {}, NOW);
    expect(has).toMatchObject({
      bankId: 'bank-acb',
      bankAccountNumber: '999',
      bankAccountName: null,
    });
  });

  it('ngày vừa điền sai quy tắc (nghỉ trước vào làm) thì bỏ, ô khác vẫn điền', () => {
    const e = employee({
      status: 'INACTIVE',
      leaveDate: new Date('2025-01-01'),
    });
    const changed = fillEmptyEmployeeFields(
      e,
      { startDate: new Date('2026-01-01'), jobTitle: 'KTV' },
      {},
      NOW,
    );
    expect(changed).toBe(true);
    expect(e.startDate).toBeNull();
    expect(e.jobTitle).toBe('KTV');
  });

  it('extra_data chỉ thêm khóa chưa có', () => {
    const e = employee();
    fillEmptyEmployeeFields(
      e,
      {},
      { gender: 'Nam', socialInsuranceNo: '123' },
      NOW,
    );
    expect(e.extraData).toEqual({ gender: 'Nữ', socialInsuranceNo: '123' });
  });
});

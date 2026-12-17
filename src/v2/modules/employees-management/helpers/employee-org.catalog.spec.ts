import {
  departmentLabel,
  detectEmploymentTypeFromTitle,
  EMPLOYEE_DEPARTMENT_CODES,
  employmentTypeLabel,
  getEmployeeCatalog,
  resolveDepartment,
  resolveEmploymentType,
} from './employee-org.catalog';

describe('employee-org.catalog', () => {
  it('danh mục có 11 phòng ban và 3 hình thức, mã không trùng', () => {
    const catalog = getEmployeeCatalog();
    expect(catalog.departments).toHaveLength(11);
    expect(catalog.employmentTypes.map((t) => t.code)).toEqual([
      'APPRENTICE',
      'PROBATION',
      'OFFICIAL',
    ]);
    expect(new Set(EMPLOYEE_DEPARTMENT_CODES).size).toBe(11);
  });

  it.each([
    ['SERVICE', 'SERVICE'],
    ['Dịch vụ', 'SERVICE'],
    ['phòng dịch vụ', 'SERVICE'],
    ['HCNS', 'HR_ADMIN'],
    ['Hành chính - Nhân sự', 'HR_ADMIN'],
    ['Xưởng đồng - sơn', 'BODY_PAINT'],
    ['XMĐ', 'EV'],
    ['xmd', 'EV'],
    ['Bộ phận kho', 'WAREHOUSE'],
    ['  kế   toán ', 'ACCOUNTING'],
  ])('resolveDepartment(%p) = %p', (text, code) => {
    expect(resolveDepartment(text)).toBe(code);
  });

  it('phòng ban không có trong danh mục hoặc trống → null', () => {
    expect(resolveDepartment('Phòng bí mật')).toBeNull();
    expect(resolveDepartment('')).toBeNull();
    expect(resolveDepartment(null)).toBeNull();
  });

  it('resolveEmploymentType khớp mã, nhãn và tên khác', () => {
    expect(resolveEmploymentType('Học việc')).toBe('APPRENTICE');
    expect(resolveEmploymentType('thu viec')).toBe('PROBATION');
    expect(resolveEmploymentType('OFFICIAL')).toBe('OFFICIAL');
    expect(resolveEmploymentType('Cộng tác')).toBeNull();
  });

  // Đúng các cách ghi trong file BHXH Greenway 20261123
  it.each([
    ['HỌC VIỆC CVDV', 'APPRENTICE'],
    ['HỌC VIỆC KTV', 'APPRENTICE'],
    ['HỌC VIỆC SCC', 'APPRENTICE'],
    ['HỌC VIỆC SƠN', 'APPRENTICE'],
    ['Học Việc KTV', 'APPRENTICE'],
    ['KTV Học việc', 'APPRENTICE'],
    ['THỬ VIỆC', 'PROBATION'],
    ['THỬ VIỆC KTV SCC', 'PROBATION'],
    ['THỬ VIỆC SCC', 'PROBATION'],
    ['KTV SCC', null],
    ['TT CVDV', null],
  ])('chức vụ trong file %p → %p', (title, type) => {
    expect(detectEmploymentTypeFromTitle(title)).toBe(type);
  });

  it('detectEmploymentTypeFromTitle tách học việc / thử việc khỏi chức danh', () => {
    expect(detectEmploymentTypeFromTitle('HỌC VIỆC CVDV')).toBe('APPRENTICE');
    expect(detectEmploymentTypeFromTitle('KTV sơn (thử việc)')).toBe(
      'PROBATION',
    );
    expect(detectEmploymentTypeFromTitle('Nhân viên kinh doanh')).toBeNull();
    expect(detectEmploymentTypeFromTitle(null)).toBeNull();
  });

  it('nhãn: mã trong danh mục → nhãn; mã lạ giữ nguyên; trống → undefined', () => {
    expect(departmentLabel('SERVICE')).toBe('Dịch vụ');
    expect(departmentLabel('Phòng cũ')).toBe('Phòng cũ');
    expect(departmentLabel(null)).toBeUndefined();
    expect(employmentTypeLabel('PROBATION')).toBe('Thử việc');
  });
});
